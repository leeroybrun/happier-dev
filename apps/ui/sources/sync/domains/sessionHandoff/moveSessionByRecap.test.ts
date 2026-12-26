import { describe, expect, it } from 'vitest';
import { SPAWN_SESSION_ERROR_CODES } from '@happier-dev/protocol/spawnSession';
import { digestScopedSessionKey } from '@happier-dev/protocol/crypto/scopedSessionKeyDigestV1';
import { createPlainSessionOwnerMetadataEnvelopeV1, createSessionOwnerMetadataV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';

import { createSessionDataKeyFixture, createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { SESSION_OWNER_METADATA_PROJECTION } from '@/sync/domains/session/readSessionOwnerMetadataView';
import type { Metadata } from '@happier-dev/session-core/state';
import type { Session } from '@/sync/domains/state/storageTypes';

import { moveSessionByRecap } from './moveSessionByRecap';

const OWN = 'machine-own';
const BENS = 'machine-ben';
type MoveInput = Parameters<typeof moveSessionByRecap>[0];

/** One Session behind the ports: what a step wrote is what the next one reads. */
function sessionWorld(metadata: Record<string, unknown> = {}, facts: Partial<Session> = {}) {
    let stored = { flavor: 'claude', path: '/home/ada/app', host: 'own', homeDir: '/home/ada', machineId: OWN, permissionMode: 'default', ...metadata } as unknown as Metadata;
    let active = true;
    const steps: string[] = [];
    const started: Parameters<MoveInput['startThere']>[] = [];
    const resumed: Parameters<MoveInput['resumeHere']>[] = [];
    const read = () => {
        const owner = createSessionOwnerMetadataV1({ metadata: stored });
        if (!owner.ok) throw new Error(owner.unsupportedFields.join(', '));
        const { ownerMetadata } = owner;
        return createSessionFixture({ id: 'session-1', encryptionMode: 'e2ee', seq: 7, active, metadata: stored,
            [SESSION_OWNER_METADATA_PROJECTION]: { kind: 'owner', ownerMetadata, ownerMetadataEnvelope: createPlainSessionOwnerMetadataEnvelopeV1(ownerMetadata) }, ...facts });
    };
    const move = async (targetMachineId: string, overrides: Partial<MoveInput> = {}) => await moveSessionByRecap({
        targetMachineId, serverId: 'home', requestId: 'request-1', settings: { sessionReplayMaxSeedChars: 9000 },
        readForeignMachineRole: id => id === BENS ? 'manage' : undefined,
        opened: { session: read(), machineId: stored.machineId ?? null },
        readSession: async () => ({ session: read() }),
        readDataKey: async () => createSessionDataKeyFixture(),
        checkFolder: async () => null,
        checkAgent: async () => null,
        stop: async () => { steps.push('stop'); active = false; return null; },
        updateMetadata: async update => { steps.push('write'); stored = update(stored); },
        startThere: async (...args) => {
            const refused = 'movesSession' in args[1] ? await args[1].movesSession.leave() : null;
            if (refused) return refused;
            steps.push('start'); started.push(args); return { ok: true, sessionId: 'movesSession' in args[1] ? 'session-1' : 'copy-1' };
        },
        resumeHere: async (...args) => { steps.push('resume'); resumed.push(args); return null; },
        ...overrides,
    });
    return { move, steps, started, resumed, metadata: () => stored, write: (next: Metadata) => { stored = next; } };
}

describe('moveSessionByRecap', () => {
    it('starts a Session that never chose a permission mode with the default one', async () => {
        const world = sessionWorld({ permissionMode: undefined });
        expect(await world.move(BENS, { targetPath: '/home/ben/app' })).toMatchObject({ ok: true });
        expect(world.started[0]?.[0].start).toMatchObject({ permissionMode: 'default', configuration: { permissionIntent: { value: 'default' } } });
    });

    it('starts the stopped Session on the other computer as it was, and brings it back to where its Agent stopped', async () => {
        const world = sessionWorld({ allowedTools: ['Read'], workspaceWrites: 'deny', approvalProfileId: 'careful', permissionMode: 'plan' });
        expect(await world.move(BENS, { targetPath: '/home/ben/app' })).toMatchObject({ ok: true, result: { status: { status: 'completed' } } });

        expect(world.steps).toEqual(['stop', 'write', 'start', 'write']);
        const [[moved, session]] = world.started;
        expect(moved).toMatchObject({ context: { workspaceWrites: 'deny' }, start: { executionTarget: { machineId: BENS },
            directory: { kind: 'path', path: '/home/ben/app' }, allowedTools: ['Read'], approvalProfileId: 'careful', permissionMode: 'plan', transcriptStorage: 'persisted' } });
        expect(session).toMatchObject({ movesSession: { sessionId: 'session-1', dataKey: createSessionDataKeyFixture(), recap: { maxSeedChars: 9000 } } });
        expect(world.metadata()).toMatchObject({ machineId: BENS, path: '/home/ben/app', host: '', homeDir: '',
            moveRecapV1: { machineId: OWN, path: '/home/ada/app', seenSeq: 7 } });

        expect(await world.move(OWN, { targetPath: '/home/ada/app' })).toMatchObject({ ok: true });
        expect(world.resumed[0]?.[1]).toEqual({ machineId: OWN, basePath: '/home/ada/app' });
        expect(world.metadata()).toMatchObject({ machineId: OWN, moveRecapV1: { machineId: OWN, path: '/home/ada/app', seenSeq: 7 } });
    });

    it('writes on the moved Session which secrets its start sent, and nothing for a start that was refused', async () => {
        const secrets = { machineId: BENS, installationId: 'installation-ben', resourceIds: ['tool-key'] };
        for (const accepted of [true, false, 'without secrets'] as const) {
            const written: unknown[] = [];
            const world = sessionWorld();
            await world.move(BENS, { updateMetadata: async (_update, sentSecrets) => { written.push(sentSecrets); },
                startThere: async (_moved, from) => {
                    if (!('movesSession' in from)) throw new Error('Expected a move');
                    await from.movesSession.leave();
                    if (accepted === true) from.movesSession.onSecretsSent?.(secrets);
                    return accepted ? { ok: true, sessionId: 'session-1' } : { ok: false, errorCode: 'cancelled', error: 'cancelled' };
                } });
            expect(written).toEqual(accepted ? [undefined, accepted === true ? secrets : null] : [undefined]);
        }
    });

    it('comes back to a folder or computer the Agent never worked in with a recap of everything', async () => {
        const world = sessionWorld({ machineId: BENS, path: '/home/ben/app', moveRecapV1: { v: 1, machineId: OWN, path: '/home/ada/app', seenSeq: 7 } });
        await world.move(OWN, { targetPath: '/home/ada/other', updateMetadata: async (update, sentSecrets) => {
            const next = update(world.metadata());
            expect(next.machineId).toBe(OWN);
            expect(sentSecrets).toBeNull();
            world.write(next);
        } });
        expect(world.metadata().moveRecapV1).toEqual({ v: 1, machineId: OWN, path: '/home/ada/other' });
    });

    it('keeps the names the new computer already wrote about itself', async () => {
        const world = sessionWorld();
        await world.move(BENS, { targetPath: '/home/ben/app', updateMetadata: async update => {
            world.write(world.steps.includes('start') ? { ...world.metadata(), host: 'ben', homeDir: '/home/ben' } : world.metadata());
            world.write(update(world.metadata()));
        } });
        expect(world.metadata()).toMatchObject({ machineId: BENS, host: 'ben', homeDir: '/home/ben' });
    });

    it('leaves the Session on its own computer when the other one refuses it', async () => {
        const world = sessionWorld();
        const refused = { ok: false as const, errorCode: 'context_unavailable', error: 'Try again.' };
        expect(await world.move(BENS, { startThere: async (_moved, from) => { if ('movesSession' in from) await from.movesSession.leave(); return refused; } })).toEqual(refused);
        expect(world.metadata()).toMatchObject({ machineId: OWN, path: '/home/ada/app', moveRecapV1: { machineId: OWN, seenSeq: 7 } });
    });

    it.each([[OWN, BENS], [BENS, OWN]])('keeps the original Session running when the destination %s → %s has no Agent', async (source, target) => {
        const world = sessionWorld({ machineId: source });
        const refused = { ok: false as const, errorCode: SPAWN_SESSION_ERROR_CODES.AGENT_CLI_MISSING, error: 'Agent is missing' };
        expect(await world.move(target, {
            checkAgent: async (machineId, agentTarget) => {
                expect(machineId).toBe(target);
                expect(agentTarget.identity.localId).toBe('claude');
                return refused;
            },
        })).toEqual(refused);
        expect(world.steps).toEqual([]);
        expect(world.metadata().machineId).toBe(source);
    });

    it.each([[OWN, BENS], [BENS, OWN]])('resumes the original Session after a late missing-Agent refusal %s → %s', async (source, target) => {
        const world = sessionWorld({ machineId: source });
        const refused = { ok: false as const, errorCode: SPAWN_SESSION_ERROR_CODES.AGENT_CLI_MISSING, error: 'Agent is missing' };
        const resumed: string[] = [];
        expect(await world.move(target, {
            targetPath: '/target',
            startThere: async (_moved, from) => {
                if (!('movesSession' in from)) throw new Error('Expected a move');
                return await from.movesSession.leave() ?? refused;
            },
            resumeHere: async (session, target) => {
                if (target.machineId !== source) return refused;
                expect(session.metadata?.machineId).toBe(source);
                resumed.push(target.basePath);
                return null;
            },
        })).toEqual(refused);
        expect(resumed).toEqual(['/home/ada/app']);
        expect(world.metadata()).toMatchObject({ machineId: source, path: '/home/ada/app', host: 'own', homeDir: '/home/ada' });
    });

    it('keeps running when the start is refused before it would leave, or the folder is missing there', async () => {
        const world = sessionWorld();
        const refused = { ok: false as const, errorCode: 'cancelled', error: 'cancelled' };
        expect(await world.move(BENS, { startThere: async () => refused })).toEqual(refused);
        for (const target of [BENS, 'machine-other']) {
            expect(await world.move(target, { readForeignMachineRole: () => 'manage', checkFolder: async () => refused })).toEqual(refused);
        }
        expect(world.steps).toEqual([]);
    });

    it('writes and starts nothing when the Session could not be stopped, or when files should come along', async () => {
        const world = sessionWorld();
        const busy = { ok: false as const, errorCode: 'session_stop_requested', error: 'Still stopping.' };
        expect(await world.move(BENS, { stop: async () => busy })).toEqual(busy);
        expect(await world.move(BENS, { workspaceAction: { kind: 'linked_workspace' } })).toMatchObject({ ok: false, errorCode: 'unsupported_action' });
        expect(world.steps).toEqual([]);
    });

    it.each([
        ['between two own computers', 'machine-other', {}, {}],
        ['whose messages are only on its computer', BENS, {}, { currentStorageState: 'machine_only' }],
    ] as const)('is not the way for a Session %s', async (_name, target, metadata, facts) => {
        const world = sessionWorld(metadata, facts);
        expect(await world.move(target)).toBeNull();
        expect(world.steps).toEqual([]);
    });

    it('moves a plain Session to a shared Can use computer and back without a data key', async () => {
        const world = sessionWorld({}, { encryptionMode: 'plain' });
        const readForeignMachineRole = (id: string) => id === BENS ? 'use' as const : undefined;
        const readDataKey = async () => { throw new Error('A plain Session has no data key'); };
        const access = { readForeignMachineRole, readDataKey };

        expect(await world.move(BENS, { ...access, targetPath: '/home/ben/app' })).toMatchObject({ ok: true });
        expect(world.started[0]?.[1]).toMatchObject({ movesSession: { sessionId: 'session-1', dataKey: null } });
        expect(world.metadata().machineId).toBe(BENS);

        expect(await world.move(OWN, { ...access, targetPath: '/home/ada/app' })).toMatchObject({ ok: true });
        expect(world.resumed[0]?.[1]).toEqual({ machineId: OWN, basePath: '/home/ada/app' });
        expect(world.metadata().machineId).toBe(OWN);
    });

    it('keeps a plain Direct Session on the native path even with only Can use', async () => {
        const world = sessionWorld({}, { encryptionMode: 'plain', currentStorageState: 'machine_only' });
        expect(await world.move(BENS, { readForeignMachineRole: () => 'use' })).toBeNull();
        expect(world.steps).toEqual([]);
    });

    it.each([[OWN, BENS], [BENS, OWN]])('keeps the native move for a plain Session with Can manage %s → %s', async (source, target) => {
        const world = sessionWorld({ machineId: source }, { encryptionMode: 'plain' });
        expect(await world.move(target)).toBeNull();
        expect(world.steps).toEqual([]);
    });

    it('tells the other computer that the first messages belong to a Session it can not read', async () => {
        const world = sessionWorld({ forkV1: { v: 1, parentSessionId: 'parent', parentCutoffSeqInclusive: 3, createdAtMs: 1, strategy: 'replay' } });
        await world.move(BENS);
        expect(world.started[0]?.[1]).toMatchObject({ movesSession: { recap: { beganAsFork: true } } });
    });

    describe('with a copy', () => {
        const ben = { machineId: BENS, path: '/home/ben/app' };

        it('starts a new Session beside this one, as this one runs, and leaves this one alone', async () => {
            const world = sessionWorld({ ...ben, allowedTools: ['Read'], workspaceWrites: 'deny', permissionMode: 'plan' });
            const before = world.metadata();
            expect(await world.move(BENS, { copy: { upToSeqInclusive: 4, firstPrompt: false, draft: { text: 'Say it shorter', sourceMessageId: 'message-5' } } }))
                .toMatchObject({ ok: true, copySessionId: 'copy-1' });
            expect(world.steps).toEqual(['start']);
            expect(world.metadata()).toEqual(before);
            expect(world.started[0]?.[0]).toMatchObject({ context: { workspaceWrites: 'deny' }, start: { executionTarget: { machineId: BENS },
                directory: { kind: 'path', path: '/home/ben/app' }, allowedTools: ['Read'], permissionMode: 'plan' } });
            expect(world.started[0]?.[1]).toEqual({ copiesSession: { recap: { maxSeedChars: 9000, copies: { sessionId: 'session-1', upToSeqInclusive: 4,
                sessionKeyDigest: digestScopedSessionKey('session-1', createSessionDataKeyFixture()) } }, ownerMetadata: {
                forkV1: { v: 1, parentSessionId: 'session-1', parentCutoffSeqInclusive: 4, createdAtMs: expect.any(Number), strategy: 'replay', requestId: 'request-1' },
                forkInitialPromptV1: { v: 1, createdAtMs: expect.any(Number), text: 'Say it shorter', sourceMessageId: 'message-5' } } } });
        });

        it('starts empty from the first message', async () => {
            const world = sessionWorld(ben);
            await world.move(BENS, { copy: { upToSeqInclusive: 0, firstPrompt: true, draft: { text: 'Hello', sourceMessageId: 'message-1' } } });
            expect(world.started[0]?.[1]).toMatchObject({ copiesSession: { ownerMetadata: { forkV1: { strategy: 'first_prompt', parentCutoffSeqInclusive: 0 } } } });
            expect(world.started[0]?.[1]).not.toHaveProperty('copiesSession.recap');
        });

        it('passes the computer\u2019s refusal on, and is not the way for a Session that is not encrypted', async () => {
            const refused = { ok: false as const, errorCode: 'context_unavailable', error: 'Try again.' };
            const copy = { upToSeqInclusive: 4, firstPrompt: false };
            expect(await sessionWorld(ben).move(BENS, { copy, startThere: async () => refused })).toEqual(refused);
            expect(await sessionWorld(ben, { encryptionMode: 'plain' }).move(BENS, { copy })).toBeNull();
        });
    });
});
