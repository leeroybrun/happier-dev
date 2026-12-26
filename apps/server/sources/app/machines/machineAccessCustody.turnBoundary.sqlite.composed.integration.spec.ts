import { hostedSessionFixture } from '../../../../cli/src/daemon/testkit/hostedSession.testkit';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import {
  MACHINE_PLAIN_DATA_KEY_MARKER,
  encodePlainMachineStoredContent,
} from '@happier-dev/protocol';
import type { SocketRpcRequestPayload } from '@happier-dev/protocol/socketRpc';
import {
  CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION,
  parseAccountStoredContentCompatibilitySocketAuthV1,
} from '@happier-dev/protocol/clientCompatibility/accountStoredContentCompatibilityV1';
import { evaluateAccountStoredContentCompatibility } from '@/app/clientCompatibility/accountStoredContentCompatibility';
import { auth } from '@/app/auth/auth';
import { ensureOtherComputerSignInInTx } from '@/app/auth/accountSignIns';
import { db } from '@/storage/db';
import { inTx, type Tx } from '@/storage/inTx';
import {
  createLightSqliteHarness,
  type LightSqliteHarness,
} from '@/testkit/lightSqliteHarness';
import { eventRouter } from '@/app/events/connectionEventRouter';
import { createSocketRoomDiscoveryHarness } from '@/app/api/testkit/socketHarness';
import { forwardRpcCall } from '@/app/api/socket/rpc/forwardRpcCall';
import { setEligibleMachineAccessGrantInTx as setMachineAccessGrantInTx } from '@/testkit/machineAccessGrant.testkit';
import { removeMachineAccessGrantInTx } from './machineAccess';
import { applyMachineAccessImpactsInTx, captureMachineAccessImpactsInTx } from './machineAccessEffects';
import {
  dispatchMachineAccessLossCustody,
  recoverMachineAccessLossCustody,
} from './machineAccessCustody';
import { RpcHandlerManager } from '../../../../cli/src/api/rpc/RpcHandlerManager';
import { authorizeMachineRpcRequest } from '../../../../cli/src/api/machine/machineRpcAuthorization';
import { registerMachineAccessLossReceiver } from '../../../../cli/src/daemon/externalActions/registerMachineAccessLossReceiver';
import { createSessionLiveWorkProducer } from '../../../../cli/src/daemon/lifecycle/sessionLiveWorkProducer';
import { createRequesterSessionAccessLossEnd } from '../../../../cli/src/daemon/sessions/requesterSessionAccessLossEnd';
import { createStopSession } from '../../../../cli/src/daemon/sessions/stopSession';
import {
  legacyPidSessionTrackingKey,
  type TrackedSessionMap,
} from '../../../../cli/src/daemon/sessions/sessionTrackingKey';
import type { TrackedSession } from '../../../../cli/src/daemon/types';
import type { SessionInputLiveWork } from '../../../../cli/src/agent/runtime/session/input/_types';

// The Home's ordinary request deadline is short here so a turn can outlive it without a real 30 s wait.
const HOME_DEFAULT_DEADLINE_MS = 200;
const outlivesHomeDeadline = () =>
  new Promise((resolve) => setTimeout(resolve, HOME_DEFAULT_DEADLINE_MS * 3));
const idle: SessionInputLiveWork = {
  session: 'settled',
  input: 'settled',
  agents: 'settled',
  attention: 'settled',
  settledAt: 1,
};
const working: SessionInputLiveWork = {
  ...idle,
  session: 'active',
  input: 'active',
};

/**
 * The real Home custody owner forwards through the real RPC forwarder to the real
 * daemon receiver, Session end owner, live-work producer and Stop owner. The
 * socket ACK (Socket.IO's timeout semantics) and the session host process are the
 * boundaries; each runner's live work is its own report.
 */
async function fixture(guestMode: 'plain' | 'e2ee' = 'plain') {
  const home = mkdtempSync(join(tmpdir(), 'happier-access-loss-turn-host-'));
  const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
  const guests = await Promise.all(
    [0, 1].map(() => db.account.create({ data: { encryptionMode: guestMode } })),
  );
  const machine = await db.machine.create({
    data: {
      id: randomUUID(),
      accountId: owner.id,
      active: true,
      metadata: encodePlainMachineStoredContent({
        host: 'turn-boundary',
        platform: process.platform,
        happyCliVersion: 'test',
        homeDir: '/fixture',
        happyHomeDir: '/fixture/.happier',
      }),
      installationId: randomUUID(),
      dataEncryptionKey: new Uint8Array(
        Buffer.from(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64'),
      ),
    },
  });
  const installationId = machine.installationId!;
  const lifetime = new AbortController();
  const tracked: TrackedSessionMap = new Map();
  const activity = new Map<string, SessionInputLiveWork>();
  const producer = createSessionLiveWorkProducer({
    readSessions: () => [...tracked.values()],
    readActivity: async (session) =>
      activity.get(session.happySessionId!) ?? {
        session: 'unknown',
        input: 'unknown',
      },
  });
  let nextPid = 7100;
  let pushRevision = 0;
  const host = (accountId: string) => {
    const pid = nextPid++;
    const sessionId = randomUUID();
    let observe!: () => void;
    const session: TrackedSession = {
      trackingKey: legacyPidSessionTrackingKey(pid),
      pid,
      startedBy: 'daemon',
      happySessionId: sessionId,
      requesterWorkAttributionV1: {
        serverId: 'home',
        accountId,
        machineId: machine.id,
        installationId,
      },
      hostedSession: hostedSessionFixture({
        end: async () => {
          tracked.delete(session.trackingKey);
          producer.notifyChanged();
          observe();
          return { status: 'termination_requested' } as const;
        },
        hasReportedCommandEnd: () => !tracked.has(session.trackingKey),
        observed: new Promise<void>((resolve) => {
          observe = resolve;
        }),
      }),
    };
    tracked.set(session.trackingKey, session);
    activity.set(sessionId, idle);
    return session;
  };
  const push = (session: TrackedSession, work: SessionInputLiveWork) => {
    activity.set(session.happySessionId!, work);
    producer.notifySessionChanged(session.happySessionId!, {
      runnerPid: session.pid,
      revision: ++pushRevision,
      activity: work,
    });
  };
  const stopSession = createStopSession({
    trackedSessionsByKey: tracked,
    readHostAttachmentState: async () => ({ status: 'absent' }),
    readTerminalAttachmentInfo: async () => null,
    waitForTrackedRunnersExit: async () => true,
  });
  const failure = { resources: false };
  const connection = { offline: false };
  const rpc = new RpcHandlerManager({
    scopePrefix: machine.id,
    encryptionMode: 'plain',
    logger: () => {},
    authorizeRequest: (request, source) =>
      authorizeMachineRpcRequest(
        request,
        {
          machineId: machine.id,
          resolveCustodianAccountId: async () => owner.id,
          resolveInstallationId: () => installationId,
          verifyMachineAdmission: async () => true,
        },
        source,
      ),
  });
  registerMachineAccessLossReceiver(rpc, {
    machineId: machine.id,
    serverId: 'home',
    resolveInstallationId: () => installationId,
    readLiveWorkInventory: async () => producer.read(),
    cleanupRequesterMachineResources: async () => ({
      kind: failure.resources ? 'incomplete' : 'settled',
    }),
    endRequesterSessions: createRequesterSessionAccessLossEnd({
      serverId: 'home',
      happyHomeDir: home,
      activeServerDir: home,
      readSessions: () => tracked.values(),
      readLiveWorkItems: async () => (await producer.read('changed')).items,
      subscribeLiveWork: (sessionId, listener) =>
        producer.subscribe(listener, sessionId),
      isRequesterAccessCurrent: async () => false,
      stopSession: (session, lifecycleStateReason) =>
        stopSession(session.happySessionId!, {
          lifecycleStateReason,
          expectedTrackedRunner: { tracked: session },
        }),
      lifetimeSignal: lifetime.signal,
    }),
  });
  // What each forward asked of the transport, and each daemon answer, in order.
  const forwards: {
    ackDeadlineMs: number;
    daemonDeadlineMs: unknown;
    params: unknown;
  }[] = [];
  const answers: { params: unknown; result: unknown }[] = [];
  const openAcks = new Set<(error: Error) => void>();
  const method = `${machine.id}:${RPC_METHODS.DAEMON_MACHINE_ACCESS_LOSS}`;
  const target = {
    id: 'turn-boundary-daemon',
    data: {
      clientType: 'machine-scoped',
      userId: owner.id,
      machineId: machine.id,
      verifiedMachineInstallationId: installationId,
      accountStoredContentCompatibility: evaluateAccountStoredContentCompatibility(
        parseAccountStoredContentCompatibilitySocketAuthV1({
          accountStoredContentCompatibility: CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION,
        }),
      ),
    },
    timeout: (ackDeadlineMs: number) => ({
      emitWithAck: (_event: string, request: SocketRpcRequestPayload) =>
        new Promise<unknown>((resolve, reject) => {
          forwards.push({
            ackDeadlineMs,
            daemonDeadlineMs: request.timeoutMs,
            params: request.params,
          });
          // Socket.IO rejects an ACK that outlives its deadline, or whose socket disconnects.
          const timer =
            ackDeadlineMs < 2_147_483_647
              ? setTimeout(
                  () => reject(new Error('operation has timed out')),
                  ackDeadlineMs,
                )
              : undefined;
          const disconnect = (error: Error) => {
            clearTimeout(timer);
            reject(error);
          };
          openAcks.add(disconnect);
          void rpc
            .handleRequest(
              request as never,
              undefined,
              'authenticated_home_socket',
            )
            .then((result) => {
              answers.push({ params: request.params, result });
              openAcks.delete(disconnect);
              clearTimeout(timer);
              resolve(result);
            });
        }),
    }),
  };
  const io = createSocketRoomDiscoveryHarness(async (room) =>
    !connection.offline && room === target.id || !connection.offline && room === `rpc:${owner.id}:${method}` ? [target] : [],
  );
  eventRouter.setIo(io, {
    forwardRpc: (request) => forwardRpcCall({ io, ...request }),
  });
  const custody = {
    machineId: machine.id,
    expectedCustodianAccountId: owner.id,
    expectedInstallationId: installationId,
  };
  /** The sign-in the Home makes for a person's work on another person's computer, as its route does. */
  const signIn = async (accountId: string, machineId = machine.id) => {
    const token = await inTx(async tx => await auth.createTokenInTx(tx, accountId, { otherComputer: { v: 1, machineId } }, {
      signIn: { existing: await ensureOtherComputerSignInInTx(tx, accountId, machineId) }, kind: 'terminal', authority: 'account_automation',
    }));
    return async () => await auth.verifyToken(token) !== null;
  };
  /** One change of who may use the computer, through the producer every grant, Team and Group change uses. */
  const changeAccess = async (accountId: string, change: (tx: Tx) => Promise<unknown>) => await inTx(async tx => {
    const impacts = await captureMachineAccessImpactsInTx(tx, { machineIds: [machine.id], accountIds: [accountId] });
    await change(tx);
    await applyMachineAccessImpactsInTx(tx, { impacts: impacts.values(), grantRosterChanged: true });
  });
  const share = async (accountId: string, accessLevel: 'view' | 'admin' = 'admin') => await changeAccess(accountId, async tx =>
    await tx.machineGrant.create({ data: { principalKind: 'account', machineId: machine.id, accountId, accessLevel, accessClass: 'full', createdByAccountId: owner.id } }));
  return {
    signIn,
    changeAccess,
    share,
    connection,
    owner,
    guests,
    machine,
    custody,
    host,
    push,
    failure,
    forwards,
    answers,
    running: () => [...tracked.values()],
    withdraw: (subjectAccountId: string) =>
      dispatchMachineAccessLossCustody({ ...custody, subjectAccountId }),
    /** The daemon's socket drops: Socket.IO rejects open ACKs and the daemon cancels its transport requests. */
    disconnect: () => {
      for (const reject of openAcks)
        reject(
          Object.assign(new Error('socket disconnected'), {
            code: 'SOCKET_DISCONNECTED',
          }),
        );
      openAcks.clear();
      rpc.cancelTransportRequests();
    },
    dispose: () => {
      lifetime.abort();
      eventRouter.clearIo();
      rmSync(home, { recursive: true, force: true });
    },
  };
}

const tracker = <T>(promise: Promise<T>) => {
  const state: { done: boolean; value?: T } = { done: false };
  void promise.then((value) => {
    state.done = true;
    state.value = value;
  });
  return state;
};

describe("Machine access-loss forward lives as long as the withdrawn person's admitted turn", () => {
  let harness: LightSqliteHarness;
  beforeAll(async () => {
    harness = await createLightSqliteHarness({
      tempDirPrefix: 'happier-access-loss-turn-',
      initAuth: true,
      initEncrypt: false,
      initFiles: false,
      env: {
        HAPPIER_SERVER_IDENTITY_ID: 'srv_turn_boundary',
        AUTH_REQUIRED_LOGIN_PROVIDERS: '',
        HAPPIER_RPC_FORWARD_TIMEOUT_MS: String(HOME_DEFAULT_DEADLINE_MS),
      },
    });
  }, 120_000);
  afterAll(async () => {
    if (harness) await harness.close();
  });

  it('settles on the Home when a turn that outlives the Home default deadline ends at its boundary', async () => {
    const f = await fixture();
    try {
      const guest = f.host(f.guests[0]!.id);
      f.push(guest, working);
      const outcome = f.withdraw(f.guests[0]!.id);
      const state = tracker(outcome);
      await outlivesHomeDeadline();
      // The admitted turn keeps running and the Home is still waiting for its end, not recording a timeout.
      expect(state).toEqual({ done: false });
      expect(f.running()).toContain(guest);
      f.push(guest, idle);
      expect(await outcome).toEqual({ kind: 'settled' });
      expect(f.running()).not.toContain(guest);
      // Neither the Home ACK nor the daemon arms a deadline for this cleanup.
      expect(f.forwards).toEqual([
        {
          ackDeadlineMs: 2_147_483_647,
          daemonDeadlineMs: null,
          params: { v: 1, subjectAccountId: f.guests[0]!.id },
        },
      ]);
    } finally {
      f.dispose();
    }
  });

  it('settles an idle Session at once and keeps a real cleanup failure incomplete with its cause', async () => {
    const f = await fixture();
    try {
      const guest = f.host(f.guests[0]!.id);
      expect(await f.withdraw(f.guests[0]!.id)).toEqual({ kind: 'settled' });
      expect(f.running()).not.toContain(guest);
      f.failure.resources = true;
      f.host(f.guests[1]!.id);
      expect(await f.withdraw(f.guests[1]!.id)).toEqual({
        kind: 'incomplete',
        reason: 'cleanup_incomplete',
      });
    } finally {
      f.dispose();
    }
  });

  it("does not delay another person's withdrawal behind a long turn, live or on reconnect", async () => {
    const f = await fixture();
    try {
      const [first, second] = [
        f.host(f.guests[0]!.id),
        f.host(f.guests[1]!.id),
      ];
      f.push(first, working);
      const longTurn = tracker(f.withdraw(f.guests[0]!.id));
      expect(await f.withdraw(f.guests[1]!.id)).toEqual({ kind: 'settled' });
      expect(f.running()).toEqual([first]);
      expect(longTurn.done).toBe(false);
      // Reconnect: the census names the remaining person; a second idle person settles without waiting for the first.
      const third = f.host(f.guests[1]!.id);
      f.disconnect();
      await expect.poll(() => longTurn.done).toBe(true);
      expect(longTurn.value).toEqual({
        kind: 'incomplete',
        reason: 'forward_failed:RPC_OUTCOME_UNKNOWN',
      });
      const recovered = tracker(recoverMachineAccessLossCustody(f.custody));
      await expect.poll(() => f.running()).toEqual([first]);
      expect(f.running()).not.toContain(third);
      expect(recovered.done).toBe(false);
      // The re-dispatch joined the pending end: the turn's own settle ends the Session and answers it.
      f.push(first, idle);
      await expect.poll(() => recovered.done).toBe(true);
      expect(f.running()).toEqual([]);
      expect(
        f.answers
          .filter(
            (answer) =>
              (answer.params as { subjectAccountId?: string })
                .subjectAccountId === f.guests[0]!.id,
          )
          .map((answer) => answer.result),
      ).toContainEqual({ kind: 'settled' });
    } finally {
      f.dispose();
    }
  });

  describe('ends the sign-in this Home made for the person\'s work on that computer', () => {
    const restrict = {
      'by its owner': async (f: Awaited<ReturnType<typeof fixture>>, accountId: string) => await f.changeAccess(accountId, async tx =>
        await tx.machineGrant.updateMany({ where: { machineId: f.machine.id, accountId }, data: { accessClass: 'restricted' } })),
      'by the person': async (f: Awaited<ReturnType<typeof fixture>>, accountId: string) => await f.changeAccess(accountId, async tx =>
        await tx.machineGrant.updateMany({ where: { machineId: f.machine.id, accountId }, data: { accountSelfRestricted: true } })),
    };

    it.each((['plain', 'e2ee'] as const).flatMap(mode => (Object.keys(restrict) as (keyof typeof restrict)[]).map(who => [mode, who] as const)))(
      'when access becomes Restricted, once the running turn is done (%s, %s)', async (mode, who) => {
        const f = await fixture(mode);
        try {
          const guest = f.guests[0]!.id;
          await f.share(guest);
          const app = await auth.createToken(guest, undefined, { signIn: 'new', kind: 'account', authority: 'present_user' });
          const [here, onAnother] = [await f.signIn(guest), await f.signIn(guest, 'another-shared-computer')];
          const session = f.host(guest);
          f.push(session, working);
          await restrict[who](f, guest);
          await expect.poll(() => f.forwards.map(({ params }) => params)).toEqual([{ v: 1, subjectAccountId: guest, remainingClass: 'restricted' }]);
          expect([f.running(), await here()]).toEqual([[session], true]);
          f.push(session, idle);
          await expect.poll(here).toBe(false);
          expect(f.running()).toEqual([]);
          // Only that computer's: their App and their work on another shared computer stay signed in.
          expect([await onAnother(), await auth.verifyToken(app) !== null]).toEqual([true, true]);
        } finally { f.dispose(); }
      });

    it('when access through a Team becomes Restricted', async () => {
      const f = await fixture();
      try {
        const guest = f.guests[0]!.id;
        const team = await db.team.create({ data: { name: 'Team', memberships: { create: { accountId: guest, role: 'member' } } } });
        await f.changeAccess(guest, async tx => await tx.machineGrant.create({ data: { principalKind: 'team', machineId: f.machine.id,
          teamId: team.id, accessLevel: 'admin', accessClass: 'full', createdByAccountId: f.owner.id } }));
        const here = await f.signIn(guest);
        await f.changeAccess(guest, async tx => await tx.machineGrant.updateMany({ where: { teamId: team.id }, data: { accessClass: 'restricted' } }));
        await expect.poll(here).toBe(false);
      } finally { f.dispose(); }
    });

    it('when access is removed', async () => {
      const f = await fixture();
      try {
        const guest = f.guests[0]!.id;
        await f.share(guest);
        const [here, onAnother] = [await f.signIn(guest), await f.signIn(guest, 'another-shared-computer')];
        await f.changeAccess(guest, async tx => await tx.machineGrant.deleteMany({ where: { machineId: f.machine.id, accountId: guest } }));
        await expect.poll(here).toBe(false);
        expect(await onAnother()).toBe(true);
      } finally { f.dispose(); }
    });

    it('at once when the computer can\'t be reached, and tells the computer at its return', async () => {
      const f = await fixture();
      try {
        const guest = f.guests[0]!.id;
        await f.share(guest);
        const here = await f.signIn(guest);
        const session = f.host(guest);
        f.connection.offline = true;
        await restrict['by its owner'](f, guest);
        await expect.poll(here).toBe(false);
        expect(f.running()).toEqual([session]);
        f.connection.offline = false;
        await recoverMachineAccessLossCustody(f.custody);
        expect(f.running()).toEqual([]);
      } finally { f.dispose(); }
    });

    it('not when the computer returns to work that began with Restricted access, whose sign-in it never had', async () => {
      const f = await fixture();
      try {
        const [guest, before] = [f.guests[0]!.id, f.guests[1]!.id];
        for (const accountId of [guest, before]) {
          await f.changeAccess(accountId, async tx => await tx.machineGrant.create({ data: { principalKind: 'account', machineId: f.machine.id,
            accountId, accessLevel: 'view', accessClass: 'restricted', createdByAccountId: f.owner.id } }));
        }
        const [here, connected] = [await f.signIn(guest), await f.signIn(before)];
        // The other person's work ran with Full access, and the Home stopped before it could end their sign-in.
        await db.accountSignIn.updateMany({ where: { accountId: before }, data: { lastSeenAt: new Date() } });
        f.host(guest);
        f.host(before);
        // The computer's own person has only Restricted access there too: their own start keeps its sign-in as well.
        await db.machine.update({ where: { id: f.machine.id }, data: { accessClass: 'restricted' } });
        const own = await f.signIn(f.owner.id);
        f.host(f.owner.id);
        await recoverMachineAccessLossCustody(f.custody);
        expect([await here(), await connected(), await own()]).toEqual([true, false, true]);
        await f.changeAccess(guest, async tx => await tx.machineGrant.deleteMany({ where: { machineId: f.machine.id, accountId: guest } }));
        await expect.poll(here).toBe(false);
      } finally { f.dispose(); }
    });

    it('never when access is Full, or Full again before the turn is done', async () => {
      const f = await fixture();
      try {
        const guest = f.guests[0]!.id;
        await f.share(guest);
        const here = await f.signIn(guest);
        const session = f.host(guest);
        f.push(session, working);
        // Manage becomes Use: still Full.
        await f.changeAccess(guest, async tx => await tx.machineGrant.updateMany({ where: { accountId: guest }, data: { accessLevel: 'view' } }));
        await expect.poll(() => f.answers.length).toBe(1);
        await restrict['by its owner'](f, guest);
        await expect.poll(() => f.forwards.length).toBe(2);
        await f.changeAccess(guest, async tx => await tx.machineGrant.updateMany({ where: { accountId: guest }, data: { accessClass: 'full' } }));
        f.push(session, idle);
        await expect.poll(() => f.answers.length).toBe(2);
        await outlivesHomeDeadline();
        expect(await here()).toBe(true);
      } finally { f.dispose(); }
    });
  });

  it("returns the owner's withdrawal at once while the person's turn finishes", async () => {
    const f = await fixture();
    try {
      expect(
        await inTx((tx) =>
          setMachineAccessGrantInTx(tx, {
            actorAccountId: f.owner.id,
            machineId: f.machine.id,
            principal: { kind: 'account', accountId: f.guests[0]!.id },
            level: 'view',
          }),
        ),
      ).toMatchObject({ kind: 'saved' });
      const guest = f.host(f.guests[0]!.id);
      f.push(guest, working);
      expect(
        await inTx((tx) =>
          removeMachineAccessGrantInTx(tx, {
            actorAccountId: f.owner.id,
            machineId: f.machine.id,
            principal: { kind: 'account', accountId: f.guests[0]!.id },
          }),
        ),
      ).toMatchObject({ kind: 'removed' });
      await expect.poll(() => f.forwards.length).toBe(1);
      expect(f.answers).toEqual([]);
      expect(f.running()).toContain(guest);
      f.push(guest, idle);
      await expect
        .poll(() => f.answers)
        .toEqual([
          {
            params: { v: 1, subjectAccountId: f.guests[0]!.id },
            result: { kind: 'settled' },
          },
        ]);
      expect(f.running()).toEqual([]);
    } finally {
      f.dispose();
    }
  });
});
