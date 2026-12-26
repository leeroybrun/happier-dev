import { createSessionDraftAccountStorageFixture } from '@/dev/testkit/fixtures/sessionDraftFixtures';
import { describe, expect, it, vi } from 'vitest';
import type {
    SessionDraftAddressV1,
    SessionDraftDocumentV1} from '@happier-dev/protocol/drafts/sessionDrafts';
import type {
    SessionDraftAddressV2,
    SessionDraftDocumentV2,
    SessionDraftStoredContentEnvelopeV2,
} from '@happier-dev/protocol/drafts/sessionDraftsV2';
import {
    canonicalSessionDraftAddressV1,
    SessionDraftDocumentV1Schema,
    SessionDraftPrivatePayloadV1Schema,
} from '@happier-dev/protocol/drafts/sessionDrafts';
import {
    createSessionDraftPrivatePayloadV2} from '@happier-dev/protocol/drafts/sessionDraftsV2';

import { createDeferred, requireComposerDraftDocument } from '@/dev/testkit';
import { createSessionDraftCipher, type SessionDraftContext } from '@/sync/encryption/sessionDraftEncryption';
import { EncryptionCache } from '@/sync/encryption/encryptionCache';
import { SecretBoxEncryption } from '@/sync/encryption/encryptor';
import { SessionEncryption } from '@/sync/encryption/sessionEncryption';

import {
    createSessionDraftRepository,
    executionRunLauncherDraftFieldPath,
    isNewSessionDraftListed,
    readSessionDiscussionSelectionSourceFromDraft,
    readSessionLauncherDraftKeysFromDraft,
    readSessionNextPromptPermissionModeFromDraft,
    readSessionMessagingFromDraft,
    readSessionScmDraftFromDraft,
    type SessionDraftRepositoryCipher,
    type SessionDraftRepositoryTransport,
    type NewSessionDraftPatch,
} from './sessionDraftRepository';
import { SessionDraftContextUnavailableError } from './sessionDraftCipherError';
import { getSessionDraftDocumentField } from './sessionDraftDocumentFields';
import { sessionDraftRowKey } from './sessionDraftSerializedScope';
import { HappyError } from '@/utils/errors/errors';
import { serverAccountScopeKeySuffix } from '@/sync/domains/scope/serverAccountScope';

const scope = { serverId: 'server-a', accountId: 'account-a' } as const;
const targetScope = { serverId: 'server-b', accountId: 'account-b' } as const;
const sessionAddress = { kind: 'session', sessionId: 'session-a' } as const;
type ExistingSessionDraftDocument = SessionDraftDocumentV1 & {
    target: Extract<SessionDraftDocumentV1['target'], { kind: 'session' }>;
};
type NewSessionDraftDocument = SessionDraftDocumentV1 & {
    target: Extract<SessionDraftDocumentV1['target'], { kind: 'newSession' }>;
};

function createMemoryStorage() {
    const values = new Map<string, string>();
    return {
        values,
        getString: (key: string) => values.get(key),
        getAllKeys: () => [...values.keys()],
        set: (key: string, value: string) => values.set(key, value),
        delete: (key: string) => values.delete(key),
    };
}

/** The stored record of one draft (see `sessionDraftRowKey`). */
function draftRecordKey(replicaKey: string, recordScope: { serverId: string; accountId: string } = scope): string {
    return sessionDraftRowKey(`session-drafts-repository-v1:${serverAccountScopeKeySuffix(recordScope)}`, replicaKey);
}

it.each<NonNullable<NewSessionDraftPatch['authoring']>>([
    { primaryTeamId: 'team-1' },
    { access: { grants: [{ subject: { kind: 'team', teamId: 'team-1' }, accessLevel: 'view', canApprovePermissions: false }] } },
])('keeps deliberately authored sharing before the first prompt: %j', async (authoring) => {
    const storage = createMemoryStorage();
    const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
    const address = { kind: 'newSession', draftId: uuid(987) } as const;
    repository.writeNewSessionDraft({ scope, draftId: address.draftId, patch: { authoring }, materializationIntent: 'userEdit' });
    expect(repository.getSessionDraftSnapshot(scope, address)?.materialized).toBe(true);
    await repository.flushSessionDraftLocally({ scope });
    const reopened = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
    await reopened.prepareLocalSessionDraftScope(scope);
    expect(reopened.getSessionDraftSnapshot(scope, address)?.materialized).toBe(true);
});

describe('a sent message until its handover', () => {
    const attachment = (instanceId: string) => ({ v: 1, instanceId, attachment: { pluginId: 'acme.media', localId: 'image' },
        key: instanceId, value: {}, presentation: { label: instanceId, typeLabel: 'Image' } });
    const token = '[One](happier-ref:session:one)';
    const mention = (start: number) => ({ kind: 'happier.session', ref: 'session:one', label: 'One', tokenText: token, start, end: start + token.length });
    const read = (repository: ReturnType<typeof createSessionDraftRepository>) => {
        const composer = repository.getSessionComposerDraftSnapshot(scope, sessionAddress)?.composer;
        return { text: composer?.text.value, mentions: composer?.mentions.value, attachments: composer?.attachments.value };
    };
    const sent = { text: `ask ${token}`, mentions: [mention(4)], attachments: [attachment('sent')] };

    it('leaves the box, and a page closed before the handover finds it again with its own identity', () => {
        const storage = createMemoryStorage();
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        const recipient = { mode: 'manual', recipient: { kind: 'execution_run', runId: 'run-1' } };
        const requestedAction = { v: 1, kind: 'send_now' };
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a',
            patch: { ...sent, routing: { recipient, executionRunRequestedAction: requestedAction } } });
        const fieldIds = ['composer.text', 'composer.mentions', 'composer.attachments'] as const;
        const currentness = repository.captureSessionDraftCurrentness({ scope, address: sessionAddress, fieldIds });
        expect(repository.holdSubmittedComposerDraft({ scope, address: sessionAddress, currentness, localId: 'sent-1' })).toBe(true);
        expect(read(repository)).toEqual({ text: '', mentions: [], attachments: [] });

        const reopened = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        // Whether it arrived is the Home's to say: the box stays empty until the message is settled, and it is offered once.
        expect(read(reopened)).toEqual({ text: '', mentions: [], attachments: [] });
        const abandoned = reopened.takeAbandonedSubmittedComposerDrafts({ scope, address: sessionAddress });
        expect(abandoned).toEqual([{ localId: 'sent-1', text: sent.text, currentness }]);
        expect(reopened.takeAbandonedSubmittedComposerDrafts({ scope, address: sessionAddress })).toEqual([]);
        expect(reopened.restoreSubmittedComposerDraft({ scope, address: sessionAddress, currentness })).toBe(true);
        expect(read(reopened)).toEqual(sent);
        const document = reopened.getSessionDraftSnapshot(scope, sessionAddress)?.document;
        expect(document?.target).toMatchObject({
            kind: 'session',
            routing: { recipient: { value: recipient }, executionRunDelivery: { value: requestedAction } },
        });
        // The same identity lets a second Send rejoin the message instead of creating another one.
        expect(reopened.captureSessionDraftCurrentness({ scope, address: sessionAddress, fieldIds })).toEqual(currentness);
    });

    it('stands before what was typed since, with every reference on its own words', () => {
        const storage = createMemoryStorage();
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: sent });
        const currentness = repository.captureSessionDraftCurrentness({ scope, address: sessionAddress });
        repository.holdSubmittedComposerDraft({ scope, address: sessionAddress, currentness, localId: 'sent-1' });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a',
            patch: { text: `${token} again`, mentions: [mention(0)], attachments: [attachment('new')] } });
        const both = { text: `ask ${token}\n\n${token} again`, mentions: [mention(4), mention(6 + token.length)], attachments: [attachment('sent'), attachment('new')] };

        expect(repository.restoreSubmittedComposerDraft({ scope, address: sessionAddress, currentness })).toBe(true);
        expect(read(repository)).toEqual(both);
    });

    it('keeps the Home copy until the handover, then removes it', async () => {
        const remote = createRemote();
        const repository = createSessionDraftRepository({ storage: createMemoryStorage(), cipher: plainCipher(), transport: remote.transport, syncEnabled: true });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: sent });
        await repository.flushSessionDraft({ scope, address: sessionAddress });
        const currentness = repository.captureSessionDraftCurrentness({ scope, address: sessionAddress });
        repository.holdSubmittedComposerDraft({ scope, address: sessionAddress, currentness, localId: 'sent-1' });
        await repository.flushSessionDraft({ scope, address: sessionAddress });
        expect(remote.readCurrent()?.content).not.toBeNull();

        expect(repository.clearSessionDraftCurrentnessLocal({ scope, address: sessionAddress, currentness })).toBe(true);
        await repository.flushSessionDraft({ scope, address: sessionAddress });
        expect(remote.readCurrent()?.content).toBeNull();
        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toBeNull();
    });

    it('lets a start or reconnect go on, and save the other drafts, while the message has no answer', async () => {
        const memory = createMemoryStorage();
        const first = createSessionDraftRepository({ storage: memory, cipher: plainCipher(), transport: createRemote().transport, syncEnabled: true });
        first.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: sent });
        first.holdSubmittedComposerDraft({ scope, address: sessionAddress, localId: 'sent-1',
            currentness: first.captureSessionDraftCurrentness({ scope, address: sessionAddress }) });
        const other = { kind: 'newSession', draftId: uuid(881) } as const;
        first.writeNewSessionDraft({ scope, draftId: other.draftId, materializationIntent: 'userEdit', patch: { text: 'another draft' } });

        // The reloaded page. A retry that never lets go would also hang this test, so the storage ends it.
        let flushes = 0;
        const storage = { ...memory, prepare: async () => { if ((flushes += 1) > 50) throw new Error('the retry never lets go'); } };
        const reloaded = createSessionDraftRepository({ storage, cipher: plainCipher(), transport: createRemote().transport, syncEnabled: true });
        await reloaded.retryPendingSessionDrafts(scope);

        expect(reloaded.getSessionDraftSnapshot(scope, other)?.status).toBe('clean');
        expect(reloaded.takeAbandonedSubmittedComposerDrafts({ scope, address: sessionAddress })).toMatchObject([{ localId: 'sent-1' }]);
    });
});

it('re-reads only the transferred draft after subscribe while retaining sibling draft ownership', async () => {
    const storage = createMemoryStorage();
    const main = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
    main.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'Before move' } });
    main.writeExistingSessionDraft({ scope, sessionId: 'sibling', patch: { text: 'Sibling' } });
    await main.flushSessionDraftLocally({ scope });
    const destination = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
    destination.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'Edited in window' } });
    await destination.flushSessionDraftLocally({ scope });
    const changed = vi.fn();
    const unsubscribe = main.subscribeSessionDraft(scope, sessionAddress, changed);
    const sibling = main.getSessionDraftSnapshot(scope, { kind: 'session', sessionId: 'sibling' });
    await main.reloadSessionDraftFromLocalPersistence({ scope, address: sessionAddress });
    expect(main.getSessionComposerDraftSnapshot(scope, sessionAddress)?.composer.text.value).toBe('Edited in window');
    expect(main.getSessionDraftSnapshot(scope, { kind: 'session', sessionId: 'sibling' })).toBe(sibling);
    expect(changed).toHaveBeenCalledTimes(1);
    unsubscribe();
});

function plainCipher(): SessionDraftRepositoryCipher {
    return {
        seal: vi.fn(async (address: SessionDraftAddressV2, document: SessionDraftDocumentV2) => ({
            t: 'plain' as const,
            v: createSessionDraftPrivatePayloadV2(address, document),
        })),
        open: vi.fn(async (address, content) => {
            if (content.t !== 'plain') return null;
            expect(content.v.address).toEqual(address);
            return content.v.document;
        }),
    };
}

function createRemote(
    initial?: Readonly<{ revision: number; content: SessionDraftStoredContentEnvelopeV2 | null; createdAt: number; updatedAt: number }>,
    address: SessionDraftAddressV2 = sessionAddress,
) {
    let current: { revision: number; content: SessionDraftStoredContentEnvelopeV2 | null; createdAt: number; updatedAt: number } | null = initial ? { ...initial } : null;
    const transport: SessionDraftRepositoryTransport = {
        read: vi.fn(async () => {
            if (!current) return { status: 'absent' as const };
            if (current.content === null) return { status: 'deleted' as const, record: { ...current, address } };
            return { status: 'present' as const, record: { ...current, address } };
        }),
        list: vi.fn(async () => ({ items: [], nextAfter: undefined })),
        mutate: vi.fn(async ({ expectedRevision, content }) => {
            const currentRevision = current?.revision ?? 'absent';
            if (currentRevision !== expectedRevision) {
                return {
                    status: 'conflict' as const,
                    current: current
                        ? { address, ...current }
                        : { status: 'absent' as const },
                };
            }
            const now = 100 + (current?.revision ?? 0);
            current = {
                revision: current ? current.revision + 1 : 0,
                content,
                createdAt: current?.createdAt ?? now,
                updatedAt: now,
            };
            return { status: 'updated' as const, record: { address, ...current } };
        }),
    };
    return {
        transport,
        readCurrent: () => current,
        replaceCurrent: (next: NonNullable<typeof current>) => { current = next; },
    };
}

function uuid(value: number): string {
    return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}

describe('sessionDraftRepository', () => {
    it('prepares a frame-local New Session draft without reading the Account transport', async () => {
        const storage = createMemoryStorage();
        const draftId = uuid(955);
        const address = { kind: 'newSession' as const, draftId };
        const writer = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        writer.writeNewSessionDraft({ scope, draftId, patch: { text: 'Frame-owned draft' }, materializationIntent: 'userEdit' });
        const remote = createRemote(undefined, address);
        const reader = createSessionDraftRepository({ storage, cipher: plainCipher(), transport: remote.transport, syncEnabled: true });

        await reader.prepareLocalSessionDraftScope(scope);

        expect(remote.transport.read).not.toHaveBeenCalled();
        expect(reader.getSessionComposerDraftSnapshot(scope, address)?.composer.text.value).toBe('Frame-owned draft');
    });

    it('recovers only an unambiguous locally retained New Session launch after a repository reload', async () => {
        const storage = createMemoryStorage();
        const interruptedDraftId = uuid(956);
        const writer = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        writer.writeNewSessionDraft({ scope, draftId: interruptedDraftId,
            patch: { text: 'Preserve this first turn' }, materializationIntent: 'userEdit' });
        writer.writeSessionDraftLocalSupplement({ scope,
            address: { kind: 'newSession', draftId: interruptedDraftId },
            patch: { launchUserAttemptId: 'interrupted-attempt', embedNewSessionOwnerId: 'embed-parent' } });

        const restored = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        await restored.prepareLocalSessionDraftScope(scope);
        expect(restored.resolveInterruptedNewSessionDraftId(scope, 'embed-parent')).toBe(interruptedDraftId);

        const appDraftId = uuid(958);
        restored.writeNewSessionDraft({ scope, draftId: appDraftId,
            patch: { text: 'Signed-in app launch' }, materializationIntent: 'userEdit' });
        restored.writeSessionDraftLocalSupplement({ scope,
            address: { kind: 'newSession', draftId: appDraftId },
            patch: { launchUserAttemptId: 'app-attempt' } });
        expect(restored.resolveInterruptedNewSessionDraftId(scope, 'embed-parent')).toBe(interruptedDraftId);

        const competingDraftId = uuid(957);
        restored.writeNewSessionDraft({ scope, draftId: competingDraftId,
            patch: { text: 'A different in-flight launch' }, materializationIntent: 'userEdit' });
        restored.writeSessionDraftLocalSupplement({ scope,
            address: { kind: 'newSession', draftId: competingDraftId },
            patch: { launchUserAttemptId: 'competing-attempt', embedNewSessionOwnerId: 'embed-parent' } });
        expect(restored.resolveInterruptedNewSessionDraftId(scope, 'embed-parent')).toBeNull();
    });

    it('seals the qualified Doc passage in the existing Account draft payload and restores it on another repository', async () => {
        const address = { kind: 'newDiscussion' } as const;
        const passage = { ref: { kind: 'doc' as const, artifactId: 'notes', serverId: scope.serverId },
            revision: { headerVersion: 3, bodyVersion: 7 }, range: { start: 8, end: 21 }, quote: 'private quote' };
        const cipher = createSessionDraftCipher({ accountStorage: createSessionDraftAccountStorageFixture('e2ee', { type: 'legacy', secret: new Uint8Array(32).fill(7) }),
            getSessionContext: () => null, randomBytes: length => new Uint8Array(length).fill(9) });
        const remote = createRemote(undefined, address);
        const first = createSessionDraftRepository({ storage: createMemoryStorage(), cipher, transport: remote.transport, syncEnabled: true });
        const submission = { attemptLocalId: 'original-attempt', title: 'Review', content: {
            kind: 'doc_passage_comment' as const, passage, content: { v: 1 as const, parts: [{ t: 'text' as const, text: 'Review this' }] },
        } };
        const recipients = [{ kind: 'session' as const, sessionId: 'private-reviewer' }, { kind: 'account' as const, accountId: 'private-person' }];
        first.writeDiscussionSessionDraft({ scope, address, patch: { text: 'Review this', passage, submission, recipients } });
        await first.flushSessionDraft({ scope, address });
        expect(remote.readCurrent()?.content?.t).toBe('encrypted');
        expect(JSON.stringify(remote.readCurrent())).not.toContain(passage.quote);
        expect(JSON.stringify(remote.readCurrent())).not.toContain('private-reviewer');
        const restored = createSessionDraftRepository({ storage: createMemoryStorage(), cipher, transport: remote.transport, syncEnabled: true });
        await restored.materializeExact(scope, address);
        expect(restored.getSessionDraftSnapshot(scope, address)?.document).toMatchObject({ passage: { value: passage }, submission: { value: submission }, recipients: { value: recipients } });
        await restored.purgeSessionDraftPresentation({ scope, address, fieldIds: ['passage', 'submission'] });
        await restored.materializeExact(scope, address);
        const afterRefusal = createSessionDraftRepository({ storage: createMemoryStorage(), cipher, transport: remote.transport, syncEnabled: true });
        await afterRefusal.materializeExact(scope, address);
        const afterRead = afterRefusal.getSessionDraftSnapshot(scope, address)?.document;
        expect(afterRead).not.toHaveProperty('passage');
        expect(afterRead).not.toHaveProperty('submission');
        expect(afterRead).toMatchObject({ recipients: { value: recipients } });
        expect(afterRefusal.getSessionComposerDraftSnapshot(scope, address)?.composer.text.value).toBe('Review this');
    });

    it('preserves a pending model Ask and its retry identity across persistence and reload', async () => {
        const storage = createMemoryStorage();
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        const intent = { kind: 'ask_new_session', launch: {
            executionTarget: { serverId: scope.serverId, machineId: 'macbook' },
            directory: { kind: 'path', path: '/workspace/checkout' },
            agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
        } } as const;
        repository.writeExistingSessionDraft({ scope, sessionId: sessionAddress.sessionId, patch: { text: 'Check this change', sessionMessaging: intent } });
        const attempt = repository.getOrCreateSessionMessagingDraftMutationAttempt({ scope, sessionId: sessionAddress.sessionId,
            currentness: repository.captureSessionDraftCurrentness({ scope, address: sessionAddress }), intent });
        await repository.flushSessionDraftLocally({ scope });
        const reloaded = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        await reloaded.reloadSessionDraftFromLocalPersistence({ scope, address: sessionAddress });
        expect(readSessionMessagingFromDraft(reloaded.getSessionDraftSnapshot(scope, sessionAddress)?.document)).toEqual(intent);
        expect(reloaded.getOrCreateSessionMessagingDraftMutationAttempt({ scope, sessionId: sessionAddress.sessionId,
            currentness: reloaded.captureSessionDraftCurrentness({ scope, address: sessionAddress }), intent })).toEqual(attempt);
    });

    it('retains one local message identity for the exact captured Session draft across reloads and Homes', () => {
        const storage = createMemoryStorage();
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        repository.writeExistingSessionDraft({ scope, sessionId: sessionAddress.sessionId, patch: {
            text: 'Question', sessionMessaging: { kind: 'ask', target: { selector: 'workers' } },
        } });
        const capture = () => repository.captureSessionDraftCurrentness({ scope, address: sessionAddress });
        const intent = { kind: 'ask', target: { selector: 'workers' }, reply: 'return' } as const;
        const first = repository.getOrCreateSessionMessagingDraftMutationAttempt({ scope, sessionId: sessionAddress.sessionId, currentness: capture(), intent });
        expect(first?.localId).toBeTruthy();
        expect(repository.getOrCreateSessionMessagingDraftMutationAttempt({ scope, sessionId: sessionAddress.sessionId, currentness: capture(), intent }))
            .toEqual(first);
        const restored = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        expect(restored.getOrCreateSessionMessagingDraftMutationAttempt({ scope, sessionId: sessionAddress.sessionId, currentness: capture(), intent }))
            .toEqual(first);
        repository.writeExistingSessionDraft({ scope, sessionId: sessionAddress.sessionId, patch: { text: 'Changed question' } });
        const changedText = repository.getOrCreateSessionMessagingDraftMutationAttempt({ scope, sessionId: sessionAddress.sessionId, currentness: capture(), intent });
        expect(changedText?.localId).not.toBe(first?.localId);
        const changedTarget = repository.getOrCreateSessionMessagingDraftMutationAttempt({ scope, sessionId: sessionAddress.sessionId,
            currentness: capture(), intent: { ...intent, target: { selector: 'manager' } } });
        expect(changedTarget?.localId).not.toBe(changedText?.localId);
        const changedReply = repository.getOrCreateSessionMessagingDraftMutationAttempt({ scope, sessionId: sessionAddress.sessionId,
            currentness: capture(), intent: { ...intent, target: { selector: 'manager' }, reply: 'wait' } });
        expect(changedReply?.localId).not.toBe(changedTarget?.localId);
        if (!first || !changedReply) throw new Error('Expected retained message attempts');
        expect(repository.clearSessionMessagingDraftMutationAttempt({ scope, sessionId: sessionAddress.sessionId, localId: first.localId })).toBe(false);
        expect(repository.readSessionMessagingDraftMutationAttempt({ scope, sessionId: sessionAddress.sessionId })).toEqual(changedReply);
        repository.writeExistingSessionDraft({ scope: targetScope, sessionId: sessionAddress.sessionId, patch: { text: 'Other Home question' } });
        const otherHome = repository.getOrCreateSessionMessagingDraftMutationAttempt({ scope: targetScope, sessionId: sessionAddress.sessionId,
            currentness: repository.captureSessionDraftCurrentness({ scope: targetScope, address: sessionAddress }), intent });
        expect(otherHome?.localId).not.toBe(changedReply.localId);
        expect(repository.clearSessionMessagingDraftMutationAttempt({ scope, sessionId: sessionAddress.sessionId, localId: changedReply.localId })).toBe(true);
        expect(repository.readSessionMessagingDraftMutationAttempt({ scope, sessionId: sessionAddress.sessionId })).toBeNull();
        expect(readSessionMessagingFromDraft(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document))
            .toEqual({ kind: 'ask', target: { selector: 'workers' } });
        expect(repository.readSessionMessagingDraftMutationAttempt({ scope: targetScope, sessionId: sessionAddress.sessionId })).toEqual(otherHome);
    });
    it('restores frozen message targets and admitted receipts only from the device-local attempt', () => {
        const storage = createMemoryStorage();
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        repository.writeExistingSessionDraft({ scope, sessionId: sessionAddress.sessionId, patch: { text: 'Question' } });
        const intent = { kind: 'ask', target: { selector: 'workers' }, reply: 'return' } as const;
        const attempt = repository.getOrCreateSessionMessagingDraftMutationAttempt({ scope, sessionId: sessionAddress.sessionId,
            currentness: repository.captureSessionDraftCurrentness({ scope, address: sessionAddress }), intent });
        if (!attempt) throw new Error('Expected an exact draft attempt');
        const targets = { actionId: 'session.message.send', field: 'sessionId', selector: true,
            targets: [{ serverId: scope.serverId, sessionId: 'accepted-worker' }, { serverId: scope.serverId, sessionId: 'refused-worker' }] };
        const results = targets.targets.map((target, index) => ({ target, result: index === 0
            ? { ok: true as const, result: { status: 'accepted' as const, localId: attempt.localId } }
            : { ok: false as const, errorCode: 'permission_denied', error: 'Unavailable' } }));
        repository.writeSessionDraftLocalSupplement({ scope, address: sessionAddress, patch: {
            sessionMessagingMutationAttempt: { ...attempt, custody: { targets, results } },
        } });
        const restored = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        expect(restored.getOrCreateSessionMessagingDraftMutationAttempt({ scope, sessionId: sessionAddress.sessionId,
            currentness: repository.captureSessionDraftCurrentness({ scope, address: sessionAddress }), intent }))
            .toEqual({ ...attempt, custody: { targets, results } });
        expect(restored.retainSessionMessagingDraftCustody({ scope, sessionId: sessionAddress.sessionId, localId: 'another-attempt',
            custody: { targets, results } })).toBe(false);
        expect(() => restored.retainSessionMessagingDraftCustody({ scope, sessionId: sessionAddress.sessionId, localId: attempt.localId,
            custody: { targets: { ...targets, targets: [{ serverId: scope.serverId, sessionId: 'new-worker' }] }, results: [] } }))
            .toThrow('already frozen');
        expect(JSON.stringify(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document)).not.toContain('accepted-worker');
        repository.writeExistingSessionDraft({ scope, sessionId: sessionAddress.sessionId, patch: { text: 'New question' } });
        expect(repository.retainSessionMessagingDraftCustody({ scope, sessionId: sessionAddress.sessionId, localId: attempt.localId,
            custody: { targets, results } })).toBe(false);
        expect(repository.getOrCreateSessionMessagingDraftMutationAttempt({ scope, sessionId: sessionAddress.sessionId,
            currentness: repository.captureSessionDraftCurrentness({ scope, address: sessionAddress }), intent }))
            .not.toHaveProperty('custody');
    });
    it('keeps retired Session-addressed Discussion replicas unread and unchanged while writing independent drafts', () => {
        const storage = createMemoryStorage();
        const oldKey = 'session/session-old/new-discussion';
        const oldReplica = {
            address: { kind: 'newDiscussion', sessionId: 'session-old' },
            baseRevision: 'absent', baseRawDocument: null,
            localRawDocument: { v: 2, target: { kind: 'newDiscussion', sessionId: 'session-old' }, composer: {
                text: { mutationId: uuid(1), value: 'Retain the old draft' },
                mentions: { mutationId: uuid(2), value: [] }, attachments: { mutationId: uuid(3), value: [] },
            } },
            pendingFieldMutations: [], status: 'clean', conflict: null,
            createdAt: 1, updatedAt: 1, materialized: true, deleteWhenEmpty: false, localSupplement: {},
        };
        const storageKey = `session-drafts-repository-v1:${serverAccountScopeKeySuffix(scope)}`;
        storage.set(storageKey, JSON.stringify({ v: 2, replicas: { [oldKey]: oldReplica } }));
        const cipher = createSessionDraftCipher({ accountStorage: createSessionDraftAccountStorageFixture('plain'),
            getSessionContext: () => { throw new Error('A retired Session draft must not be opened'); },
            randomBytes: length => new Uint8Array(length) });
        const repository = createSessionDraftRepository({ storage, cipher, syncEnabled: false, randomUUID: () => uuid(4) });
        expect(repository.getSessionDraftSnapshot(scope, { kind: 'newDiscussion' })).toBeNull();
        repository.writeDiscussionSessionDraft({ scope, address: { kind: 'newDiscussion' }, patch: { text: 'Independent' } });
        expect(JSON.parse(storage.getString(draftRecordKey(oldKey))!)).toEqual(oldReplica);
        expect(storage.getString(storageKey)).toBeUndefined();
        expect(repository.getSessionComposerDraftSnapshot(scope, { kind: 'newDiscussion' })?.composer.text.value).toBe('Independent');
    });

    it('retains deliberate Discussion reply intent across repository reload and clears it through field currentness', async () => {
        const storage = createMemoryStorage();
        const address = { kind: 'discussion' as const, discussionId: 'reply-draft' };
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        repository.writeDiscussionSessionDraft({ scope, address, patch: { text: 'Reply text', replyTarget: { kind: 'message', messageId: 'chosen' } } });
        await repository.flushSessionDraftLocally({ scope });
        const restored = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        expect(restored.getSessionDraftSnapshot(scope, address)?.document).toMatchObject({ replyTarget: { value: { kind: 'message', messageId: 'chosen' } } });
        expect(restored.getSessionDraftSnapshot(targetScope, address)).toBeNull();
        const currentness = restored.captureSessionDraftCurrentness({ scope, address, fieldIds: ['replyTarget'] });
        restored.clearSessionDraftCurrentnessLocal({ scope, address, currentness, fieldIds: ['replyTarget'] });
        expect(getSessionDraftDocumentField(restored.getSessionDraftSnapshot(scope, address)?.document, { kind: 'replyTarget' })).toBeNull();
        expect(restored.getSessionComposerDraftSnapshot(scope, address)?.composer.text.value).toBe('Reply text');
    });

    it('retains launcher content separately from the parent composer across reload and scoped clearing', () => {
        const storage = createMemoryStorage();
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false, randomUUID: () => uuid(986) });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'Parent draft' } });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: {
            executionRunLauncher: { key: 'conversation', patch: { text: 'Unsent Run', selection: { modelId: 'chosen-model' } } },
        } });
        const restored = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        const document = restored.getSessionDraftSnapshot(scope, sessionAddress)?.document;
        expect(restored.getSessionComposerDraftSnapshot(scope, sessionAddress))
            .toBe(restored.getSessionComposerDraftSnapshot(scope, sessionAddress));
        expect(restored.getSessionDraftSnapshot(scope, sessionAddress)?.document).toBe(document);
        expect(document).toMatchObject({ composer: { text: { value: 'Parent draft' } }, extensions: { happier: {
            'executionRunLauncherV1:conversation:text': { value: 'Unsent Run' },
            'executionRunLauncherV1:conversation:selection': { value: { modelId: 'chosen-model' } },
        } } });
        expect(restored.getSessionDraftSnapshot(targetScope, sessionAddress)).toBeNull();
        restored.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: {
            executionRunLauncher: { key: 'conversation', patch: { text: '', selection: null } },
        } });
        expect(restored.getSessionDraftSnapshot(scope, sessionAddress)?.document).toMatchObject({ composer: { text: { value: 'Parent draft' } }, extensions: {} });
    });
    it('names the launcher drafts that still hold unsent text, never the parent composer or a cleared draft', () => {
        const storage = createMemoryStorage();
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false, randomUUID: () => uuid(994) });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'Parent draft' } });
        for (const key of ['conversation', 'review:role a', 'plan']) {
            repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { executionRunLauncher: { key, patch: { text: `Unsent ${key}` } } } });
        }
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { executionRunLauncher: { key: 'plan', patch: { text: '' } } } });
        expect(readSessionLauncherDraftKeysFromDraft(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document)).toEqual(['conversation', 'review:role a']);
        expect(readSessionLauncherDraftKeysFromDraft(null)).toEqual([]);
    });
    it('edits a retained project-open draft after added stored document fields', () => {
        const storage = createMemoryStorage();
        const draftId = uuid(991);
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false, randomUUID: () => uuid(992) });
        repository.writeProjectOpenDraft({ scope, draftId, patch: { selection: { serverId: scope.serverId } } });
        const [key, raw] = [...storage.values.entries()][0]!;
        const replica = JSON.parse(raw) as { localRawDocument: Record<string, unknown> };
        replica.localRawDocument.retired = true;
        storage.values.set(key, JSON.stringify(replica));
        const restored = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false, randomUUID: () => uuid(993) });
        restored.writeProjectOpenDraft({ scope, draftId, patch: { result: { kind: 'outcomeUnknown' } } });
        expect(restored.getSessionDraftSnapshot(scope, { kind: 'projectOpen', draftId })?.document)
            .toMatchObject({ result: { value: { kind: 'outcomeUnknown' } } });
    });
    it('reads stored SCM draft fields after an added field without admitting it on new writes', () => {
        const storage = createMemoryStorage();
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false, randomUUID: () => uuid(990) });
        const pullRequest = { title: 'Keep draft', body: 'Review', draft: true, base: null };
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { scmPullRequestV1: pullRequest } });
        const [key, raw] = [...storage.values.entries()][0]!;
        const replica = JSON.parse(raw) as { localRawDocument: { extensions: { happier: { scmPullRequestV1: { value: Record<string, unknown> } } } } };
        replica.localRawDocument.extensions.happier.scmPullRequestV1.value.retired = true;
        storage.values.set(key, JSON.stringify(replica));
        const restored = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        expect(readSessionScmDraftFromDraft(restored.getSessionDraftSnapshot(scope, sessionAddress)?.document).pullRequest)
            .toEqual(pullRequest);
        const newPullRequestWithRetiredField = { ...pullRequest, retired: true };
        expect(() => restored.writeExistingSessionDraft({ scope, sessionId: 'session-a',
            patch: { scmPullRequestV1: newPullRequestWithRetiredField } })).toThrow();
    });
    it('preserves unreadable retained Open custody instead of seeding over it', () => {
        const storage = createMemoryStorage();
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), randomUUID: () => uuid(11), syncEnabled: false });
        repository.writeProjectOpenDraft({ scope, draftId: uuid(10), patch: { selection: { serverId: scope.serverId } } });
        const key = [...storage.values.keys()][0]!;
        storage.values.set(key, '{unreadable retained custody');
        const remounted = createSessionDraftRepository({ storage, cipher: plainCipher(), randomUUID: () => uuid(11), syncEnabled: false });
        expect(() => remounted.writeProjectOpenDraft({ scope, draftId: uuid(10), patch: { selection: { serverId: scope.serverId } } }))
            .toThrow('project_open_draft_unavailable');
        expect(storage.values.get(key)).toBe('{unreadable retained custody');
    });
    it.each([false, true])('retains an agent-free Open selection and uncertain effect across repository reload without a Session draft (unsupported known field: %s)', async (unsupportedKnownField) => {
        const storage = createMemoryStorage();
        const address = { kind: 'projectOpen' as const, draftId: uuid(950) };
        const input = { serverId: scope.serverId, machineId: 'machine', source: { kind: 'folder' as const, path: '/repo' }, materialization: { kind: 'attach' as const } };
        let sequence = 960;
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false, randomUUID: () => uuid(sequence++) });
        repository.writeProjectOpenDraft({ scope, draftId: address.draftId,
            patch: { selection: input, uncertainInputs: [input], result: { kind: 'outcomeUnknown' } }, materializationIntent: 'seeded' });
        await repository.flushSessionDraftLocally({ scope });
        const restored = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        expect(restored.getSessionDraftSnapshot(scope, address)?.document).toMatchObject({
            v: 2, target: { kind: 'projectOpen' }, selection: { value: input },
            uncertainInputs: { value: [input] }, result: { value: { kind: 'outcomeUnknown' } },
        });
        expect(restored.getSessionDraftSnapshot(scope, address)?.document).not.toHaveProperty('composer');
        expect(readSessionNextPromptPermissionModeFromDraft(restored.getSessionDraftSnapshot(scope, address)?.document)).toBeNull();
        expect(restored.listNewSessionDraftProjections(scope)).toEqual([]);

        const stored = [...storage.values.entries()][0];
        if (!stored) throw new Error('Expected retained Open storage');
        const [, raw] = stored;
        const replica: unknown = JSON.parse(raw);
        if (!replica || typeof replica !== 'object' || Array.isArray(replica)) throw new Error('Expected a retained draft replica');
        const openDocument = restored.getSessionDraftSnapshot(scope, address)?.document;
        if (!openDocument || !('selection' in openDocument)) throw new Error('Expected a retained Open document');
        const composerRepository = createSessionDraftRepository({ storage: createMemoryStorage(), cipher: plainCipher(), syncEnabled: false });
        composerRepository.writeExistingSessionDraft({ scope, sessionId: sessionAddress.sessionId, patch: { text: 'Not Open composer custody' } });
        const composer = composerRepository.getSessionComposerDraftSnapshot(scope, sessionAddress)?.composer;
        if (!composer) throw new Error('Expected a genuine composer fixture');
        const retainedDocument = { ...openDocument, composer,
            ...(unsupportedKnownField ? { result: { ...openDocument.result, value: { kind: 'retained-unknown-result' } } } : {}),
        };
        const key = draftRecordKey(canonicalSessionDraftAddressV1(sessionAddress));
        const mismatchedRaw = JSON.stringify({ ...replica, address: sessionAddress, localRawDocument: retainedDocument });
        storage.values.set(key, mismatchedRaw);
        const mismatched = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        expect(mismatched.getSessionDraftSnapshot(scope, sessionAddress)?.document)
            .toEqual(unsupportedKnownField ? retainedDocument : openDocument);
        expect({
            composer: mismatched.getSessionComposerDraftSnapshot(scope, sessionAddress) !== null,
            existingSession: mismatched.getExistingSessionDraftProjection(scope, sessionAddress.sessionId) !== null,
        }).toEqual({ composer: false, existingSession: false });
        expect(storage.values.get(key)).toBe(mismatchedRaw);
    });

    it('exposes the actual validated composer target without projecting a retained New Session document as a Session draft', () => {
        const storage = createMemoryStorage();
        const draftId = uuid(954);
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        repository.writeNewSessionDraft({ scope, draftId, patch: { text: 'Retained New Session' }, materializationIntent: 'seeded' });
        const stored = [...storage.values.entries()][0];
        if (!stored) throw new Error('Expected retained draft storage');
        const [, raw] = stored;
        const replica: unknown = JSON.parse(raw);
        if (!replica || typeof replica !== 'object' || Array.isArray(replica)) throw new Error('Expected retained replica');
        const key = draftRecordKey(canonicalSessionDraftAddressV1(sessionAddress));
        const retainedRaw = JSON.stringify({ ...replica, address: sessionAddress });
        storage.values.set(key, retainedRaw);
        const restored = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        expect(restored.getSessionComposerDraftSnapshot(scope, sessionAddress)).toMatchObject({ targetKind: 'newSession', composer: { text: { value: 'Retained New Session' } } });
        expect(restored.getExistingSessionDraftProjection(scope, sessionAddress.sessionId)).toBeNull();
        expect(storage.values.get(key)).toBe(retainedRaw);
    });

    it.each([
        { kind: 'session', malformation: 'null composer' },
        { kind: 'newSession', malformation: 'invalid text' },
        { kind: 'newSession', malformation: 'unsupported version' },
    ] as const)('preserves malformed retained $kind composer custody without projecting it as editable content ($malformation)', ({ kind, malformation }) => {
        const storage = createMemoryStorage();
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        const address = kind === 'session' ? sessionAddress : { kind: 'newSession' as const, draftId: uuid(952) };
        if (address.kind === 'session') repository.writeExistingSessionDraft({ scope, sessionId: address.sessionId, patch: { text: 'Retained session' } });
        else repository.writeNewSessionDraft({ scope, draftId: address.draftId, patch: {
            text: 'Retained new Session',
            authoring: { temporaryComputerActivationRef: { v: 1, activationId: uuid(953), createdOnDeviceLabel: 'Creator device' } },
        }, materializationIntent: 'seeded' });
        const document = repository.getSessionDraftSnapshot(scope, address)?.document;
        if (!document || !('composer' in document)) throw new Error('Expected a genuine composer document');
        const stored = [...storage.values.entries()][0];
        if (!stored) throw new Error('Expected retained composer storage');
        const [key, raw] = stored;
        expect(key).toBe(draftRecordKey(canonicalSessionDraftAddressV1(address)));
        const replica: unknown = JSON.parse(raw);
        if (!replica || typeof replica !== 'object' || Array.isArray(replica)) throw new Error('Expected a retained composer replica');
        const retainedDocument = malformation === 'unsupported version' ? { ...document, v: 99 } : { ...document, composer: kind === 'session' ? null : {
            ...document.composer, text: { ...document.composer.text, value: 123 },
        } };
        const retainedRaw = JSON.stringify({ ...replica, localRawDocument: retainedDocument });
        storage.values.set(key, retainedRaw);
        const restored = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        expect(restored.getSessionDraftSnapshot(scope, address)?.document).toEqual(retainedDocument);
        expect(restored.getSessionComposerDraftSnapshot(scope, address)).toBeNull();
        if (address.kind === 'session') expect(restored.getExistingSessionDraftProjection(scope, address.sessionId)).toBeNull();
        else {
            const drafts = restored.listNewSessionDraftProjections(scope);
            expect(drafts).toHaveLength(1);
            expect(drafts[0]).toMatchObject({ draftId: address.draftId, document: retainedDocument, readView: null });
            expect(isNewSessionDraftListed(drafts[0]!)).toBe(true);
            expect(restored.listNewSessionDraftProjections(scope)).toBe(drafts);
        }
        expect(storage.values.get(key)).toBe(retainedRaw);
    });

    it('does not admit Open after its recovery draft failed to persist', async () => {
        const repository = createSessionDraftRepository({ storage: { ...createMemoryStorage(), flush: async () => { throw new Error('storage unavailable'); } },
            cipher: plainCipher(), syncEnabled: false, randomUUID: () => uuid(970) });
        const draftId = uuid(951);
        repository.writeProjectOpenDraft({ scope, draftId, patch: { selection: null }, materializationIntent: 'seeded' });
        await expect(repository.flushSessionDraftLocally({ scope })).rejects.toThrow('storage unavailable');
        expect(repository.getSessionDraftSnapshot(scope, { kind: 'projectOpen', draftId })?.status).toBe('error');
    });

    it('moves one new-Session draft to the exact target Account before launch and retries idempotently', async () => {
        const address = { kind: 'newSession' as const, draftId: uuid(901) };
        const source = createRemote(undefined, address);
        const target = createRemote(undefined, address);
        const cipher = plainCipher();
        const onDraftRemoved = vi.fn();
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            scope,
            transport: source.transport,
            cipher,
            syncEnabled: true,
            onDraftRemoved,
        });
        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'preserve this exact request' },
            materializationIntent: 'userEdit',
        });
        repository.writeSessionDraftLocalSupplement({
            scope,
            address,
            patch: { launchUserAttemptId: uuid(905) },
        });

        await expect(repository.moveNewSessionDraftToScope({
            sourceScope: scope,
            targetScope,
            draftId: address.draftId,
            target: { transport: target.transport, cipher },
        })).resolves.toEqual({ status: 'moved' });
        expect(repository.getSessionDraftSnapshot(scope, address)).toBeNull();
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(targetScope, address)?.document)?.composer.text.value)
            .toBe('preserve this exact request');
        expect(repository.getSessionDraftSnapshot(targetScope, address)?.localSupplement.launchUserAttemptId)
            .toBe(uuid(905));
        expect(source.readCurrent()?.content).toBeNull();
        expect(target.readCurrent()?.content).not.toBeNull();
        expect(onDraftRemoved).not.toHaveBeenCalled();

        await expect(repository.moveNewSessionDraftToScope({
            sourceScope: scope,
            targetScope,
            draftId: address.draftId,
            target: { transport: target.transport, cipher },
        })).resolves.toEqual({ status: 'already_moved' });

        const activationRef = {
            v: 1 as const,
            activationId: uuid(904),
            createdOnDeviceLabel: 'Creator device',
        };
        repository.writeNewSessionDraft({
            scope: targetScope,
            draftId: address.draftId,
            patch: { authoring: { temporaryComputerActivationRef: activationRef } },
            materializationIntent: 'userEdit',
        });
        expect(repository.getSessionDraftSnapshot(scope, address)).toBeNull();
        expect(repository.getSessionDraftSnapshot(targetScope, address)?.document.target)
            .toMatchObject({ kind: 'newSession', authoring: { temporaryComputerActivationRef: { value: activationRef } } });
        repository.writeNewSessionDraft({
            scope: targetScope,
            draftId: address.draftId,
            patch: { authoring: { temporaryComputerActivationRef: null } },
            materializationIntent: 'userEdit',
        });
        expect(repository.getSessionDraftSnapshot(targetScope, address)?.document.target)
            .toMatchObject({ kind: 'newSession', authoring: { temporaryComputerActivationRef: { value: null } } });
    });

    it('keeps the source draft on a delete CAS conflict and moves its newer content on retry', async () => {
        const address = { kind: 'newSession' as const, draftId: uuid(902) };
        const source = createRemote(undefined, address);
        const target = createRemote(undefined, address);
        const cipher = plainCipher();
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            scope,
            transport: source.transport,
            cipher,
            syncEnabled: true,
        });
        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'first version' },
            materializationIntent: 'userEdit',
        });
        await repository.flushSessionDraft({ scope, address });
        const originalMutate = source.transport.mutate;
        let rejectDeleteOnce = true;
        const sourceTransport: SessionDraftRepositoryTransport = {
            ...source.transport,
            mutate: vi.fn(async (request) => {
            if (request.content === null && rejectDeleteOnce) {
                rejectDeleteOnce = false;
                const current = source.readCurrent()!;
                const currentDocument = repository.getSessionDraftSnapshot(scope, address)!.document;
                if (currentDocument.v !== 1) throw new Error('expected a V1 new-session draft document');
                assertNewSessionDocument(currentDocument);
                const newerDocument = createSessionDraftPrivatePayloadV2(address, {
                    ...currentDocument,
                    composer: {
                        ...currentDocument.composer,
                        text: { mutationId: uuid(903), value: 'newer synchronized version' },
                    },
                });
                source.replaceCurrent({
                    ...current,
                    revision: current.revision + 1,
                    content: { t: 'plain', v: newerDocument },
                    updatedAt: current.updatedAt + 1,
                });
            }
            return originalMutate(request);
            }),
        };
        repository.configure({ scope, transport: sourceTransport, cipher, syncEnabled: true });

        await expect(repository.moveNewSessionDraftToScope({
            sourceScope: scope,
            targetScope,
            draftId: address.draftId,
            target: { transport: target.transport, cipher },
        })).resolves.toEqual({ status: 'source_changed' });
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, address)?.document)?.composer.text.value)
            .toBe('newer synchronized version');

        await expect(repository.moveNewSessionDraftToScope({
            sourceScope: scope,
            targetScope,
            draftId: address.draftId,
            target: { transport: target.transport, cipher },
        })).resolves.toEqual({ status: 'moved' });
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(targetScope, address)?.document)?.composer.text.value)
            .toBe('newer synchronized version');
        expect(repository.getSessionDraftSnapshot(scope, address)).toBeNull();
    });

    it('preserves a local source edit that arrives while the source tombstone is in flight', async () => {
        const address = { kind: 'newSession' as const, draftId: uuid(906) };
        const source = createRemote(undefined, address);
        const target = createRemote(undefined, address);
        const cipher = plainCipher();
        let repository!: ReturnType<typeof createSessionDraftRepository>;
        let editDuringDelete = true;
        const sourceTransport: SessionDraftRepositoryTransport = {
            ...source.transport,
            mutate: vi.fn(async (request) => {
                if (request.content === null && editDuringDelete) {
                    editDuringDelete = false;
                    repository.writeNewSessionDraft({
                        scope,
                        draftId: address.draftId,
                        patch: { text: 'new local version' },
                        materializationIntent: 'userEdit',
                    });
                }
                return source.transport.mutate(request);
            }),
        };
        repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            scope,
            transport: sourceTransport,
            cipher,
            syncEnabled: true,
        });
        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'first version' },
            materializationIntent: 'userEdit',
        });

        await expect(repository.moveNewSessionDraftToScope({
            sourceScope: scope,
            targetScope,
            draftId: address.draftId,
            target: { transport: target.transport, cipher },
        })).resolves.toEqual({ status: 'source_changed' });
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, address)?.document)?.composer.text.value).toBe('new local version');

        await expect(repository.moveNewSessionDraftToScope({
            sourceScope: scope,
            targetScope,
            draftId: address.draftId,
            target: { transport: target.transport, cipher },
        })).resolves.toEqual({ status: 'moved' });
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(targetScope, address)?.document)?.composer.text.value).toBe('new local version');
    });
    it('stores and clears the canonical Discussion selection source with the primary Session draft', () => {
        const repository = createSessionDraftRepository({ storage: createMemoryStorage(), cipher: plainCipher(), syncEnabled: false });
        repository.writeExistingSessionDraft({
            scope,
            sessionId: 'session-a',
            patch: {
                text: 'selected messages',
                sessionDiscussionSelectionSourceV1: {
                    kind: 'discussion',
                    serverId: scope.serverId,
                    discussionId: 'discussion-a',
                    messageIds: ['message-2'],
                },
            },
        });

        expect(readSessionDiscussionSelectionSourceFromDraft(
            repository.getSessionDraftSnapshot(scope, { kind: 'session', sessionId: 'session-a' })?.document,
        )).toEqual({
            kind: 'discussion',
            serverId: scope.serverId,
            discussionId: 'discussion-a',
            messageIds: ['message-2'],
        });

        repository.writeExistingSessionDraft({
            scope,
            sessionId: 'session-a',
            patch: { sessionDiscussionSelectionSourceV1: null },
        });
        expect(readSessionDiscussionSelectionSourceFromDraft(
            repository.getSessionDraftSnapshot(scope, { kind: 'session', sessionId: 'session-a' })?.document,
        )).toBeNull();
    });

    it('retains next-prompt permission intent with the draft and clears only the admitted choice', () => {
        const persisted = createMemoryStorage();
        const repository = createSessionDraftRepository({ storage: persisted, cipher: plainCipher(), syncEnabled: false });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'Hello', nextPromptPermissionMode: 'read-only' } });
        const read = () => getSessionDraftDocumentField(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document ?? null,
            { kind: 'extension', pluginId: 'happier', fieldId: 'nextPromptPermissionModeV1' })?.value;
        expect(read()).toBe('read-only');
        const restored = createSessionDraftRepository({ storage: persisted, cipher: plainCipher(), syncEnabled: false });
        expect(readSessionNextPromptPermissionModeFromDraft(restored.getSessionDraftSnapshot(scope, sessionAddress)?.document))
            .toBe('read-only');
        const accepted = repository.captureSessionDraftCurrentness({ scope, address: sessionAddress });
        // Another mounted composer edits the same draft while this Send is in flight.
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { nextPromptPermissionMode: 'yolo' } });
        repository.clearSessionDraftCurrentnessLocal({ scope, address: sessionAddress, currentness: accepted,
            fieldIds: ['extensions.happier.nextPromptPermissionModeV1'] });
        expect(read()).toBe('yolo');
        const latest = repository.captureSessionDraftCurrentness({ scope, address: sessionAddress });
        repository.clearSessionDraftCurrentnessLocal({ scope, address: sessionAddress, currentness: latest,
            fieldIds: ['extensions.happier.nextPromptPermissionModeV1'] });
        expect(read()).toBeUndefined();
    });

    it('keeps the Git pane drafts on the Session draft beside the composer, outside the composer lifecycle', () => {
        const repository = createSessionDraftRepository({ storage: createMemoryStorage(), cipher: plainCipher(), syncEnabled: false });
        repository.writeExistingSessionDraft({
            scope,
            sessionId: 'session-a',
            patch: {
                scmCommitMessageV1: 'Key the settings modal by route',
                scmPullRequestV1: { title: 'Key the settings modal by route', body: 'Fixes the remount.', draft: true, base: 'dev' },
            },
        });
        const read = () => readSessionScmDraftFromDraft(
            repository.getSessionDraftSnapshot(scope, { kind: 'session', sessionId: 'session-a' })?.document,
        );
        expect(read()).toEqual({
            commitMessage: 'Key the settings modal by route',
            pullRequest: { title: 'Key the settings modal by route', body: 'Fixes the remount.', draft: true, base: 'dev' },
        });
        // A Git-only draft is not a message draft: the session list does not mark the row.
        expect(repository.getExistingSessionDraftProjection(scope, 'session-a')?.listed).toBe(false);

        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'hello' } });
        expect(repository.getExistingSessionDraftProjection(scope, 'session-a')?.listed).toBe(true);

        // Sending clears only the composer's captured fields; the Git drafts survive.
        const currentness = repository.captureSessionDraftCurrentness({ scope, address: { kind: 'session', sessionId: 'session-a' } });
        repository.clearSessionDraftCurrentnessLocal({
            scope, address: { kind: 'session', sessionId: 'session-a' }, currentness,
            fieldIds: ['composer.text', 'composer.mentions', 'composer.attachments'],
        });
        expect(read().commitMessage).toBe('Key the settings modal by route');

        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { scmCommitMessageV1: null, scmPullRequestV1: null } });
        expect(read()).toEqual({ commitMessage: '', pullRequest: null });
    });

    it('retains an in-flight PR description and its arrival beside edits across draft consumer remounts', () => {
        const persisted = createMemoryStorage();
        const repository = createSessionDraftRepository({ storage: persisted, cipher: plainCipher(), syncEnabled: false });
        const bodyDraft = { key: JSON.stringify(['/repo', 'feature', 'dev']),
            attempt: { bodyAtRequest: '', baselineResultId: 'earlier-result', baselineRevision: 3, started: null }, candidate: null };
        const pullRequest = { title: 'Describe the changes', body: '', draft: true, base: 'dev', bodyDraft };
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { scmPullRequestV1: pullRequest } });
        const read = () => readSessionScmDraftFromDraft(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document).pullRequest;
        expect(read()).toEqual(pullRequest);
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a',
            patch: { scmPullRequestV1: { ...read()!, body: 'My notes' } } });
        const restored = createSessionDraftRepository({ storage: persisted, cipher: plainCipher(), syncEnabled: false });
        const remounted = readSessionScmDraftFromDraft(restored.getSessionDraftSnapshot(scope, sessionAddress)?.document).pullRequest;
        expect(remounted).toEqual({ ...pullRequest, body: 'My notes' });
        const arrived = { ...remounted!, bodyDraft: { ...bodyDraft, attempt: null, candidate: 'Generated description' } };
        restored.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { scmPullRequestV1: arrived } });
        const movedBack = createSessionDraftRepository({ storage: persisted, cipher: plainCipher(), syncEnabled: false });
        expect(readSessionScmDraftFromDraft(movedBack.getSessionDraftSnapshot(scope, sessionAddress)?.document).pullRequest).toEqual(arrived);
        expect(movedBack.getSessionDraftSnapshot(targetScope, sessionAddress)).toBeNull();
    });

    it.each([
        { name: 'draft records', unreadableRows: 3, unreadableEnvelope: false, count: 3 },
        { name: 'the scope record', unreadableRows: 0, unreadableEnvelope: true, count: 1 },
    ])('warns once per load with only a count when $name cannot be read', ({ unreadableRows, unreadableEnvelope, count }) => {
        const storage = createMemoryStorage();
        const secret = 'private draft text';
        const addressKeys = Array.from({ length: unreadableRows }, (_, index) =>
            canonicalSessionDraftAddressV1({ kind: 'session', sessionId: `unreadable-${index}` }));
        for (const key of addressKeys) storage.set(draftRecordKey(key), `{${secret}`);
        if (unreadableEnvelope) storage.set(`session-drafts-repository-v1:${serverAccountScopeKeySuffix(scope)}`, `{${secret}`);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
            repository.listNewSessionDraftProjections(scope);
            repository.listNewSessionDraftProjections(scope);
            expect(warn).toHaveBeenCalledTimes(1);
            const message = String(warn.mock.calls[0]?.[0]);
            expect(message).toContain(String(count));
            for (const leaked of [secret, scope.accountId, scope.serverId, ...addressKeys]) expect(message).not.toContain(leaked);
        } finally {
            warn.mockRestore();
        }
    });

    it('migrates a 0.2 whole-scope record into per-draft records without loss, then writes only the edited draft', () => {
        const storage = createMemoryStorage();
        const scopeRecordKey = `session-drafts-repository-v1:${serverAccountScopeKeySuffix(scope)}`;
        // Shape written by the 0.2 repository (0.2 sessionDraftRepository.ts `persist`): every replica
        // inline in one `v: 2` record, duplicates compacted (no `baseRawDocument` or mutation `field`
        // equal to the local document), plus the 0.2 `ordinaryEntryDraftId` envelope pointer.
        const sessionDocument = createSessionDocument('typed in 0.2', uuid(970));
        const sessionReplica = {
            address: sessionAddress, baseRevision: 'absent', localRawDocument: sessionDocument,
            pendingFieldMutations: [{ path: { kind: 'composer', field: 'text' }, mutationId: uuid(971), intent: 'edit', baseMutationId: null }],
            status: 'pending', conflict: null, createdAt: 1, updatedAt: 2, materialized: true, deleteWhenEmpty: false, localSupplement: {},
        };
        const otherAddress = { kind: 'session', sessionId: 'session-b' } as const;
        const otherReplica = { ...sessionReplica, address: otherAddress,
            localRawDocument: createSessionDocument('another 0.2 draft', uuid(972)), pendingFieldMutations: [] , status: 'clean' };
        const sessionKey = canonicalSessionDraftAddressV1(sessionAddress);
        const otherKey = canonicalSessionDraftAddressV1(otherAddress);
        storage.set(scopeRecordKey, JSON.stringify({
            v: 2, ordinaryEntryDraftId: uuid(991), futureEnvelopeField: { preserved: ['opaque', 42] },
            replicas: { [sessionKey]: sessionReplica, [otherKey]: otherReplica },
        }));
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        const migrated = repository.getSessionDraftSnapshot(scope, sessionAddress);
        expect(requireComposerDraftDocument(migrated?.document)?.composer.text.value).toBe('typed in 0.2');
        expect(migrated?.status).toBe('pending');
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, otherAddress)?.document)?.composer.text.value)
            .toBe('another 0.2 draft');
        // The envelope keeps only its fields; each draft is its own record with its 0.2 bytes.
        expect(JSON.parse(storage.values.get(scopeRecordKey)!)).toEqual({
            v: 3, ordinaryEntryDraftId: uuid(991), futureEnvelopeField: { preserved: ['opaque', 42] },
        });
        expect(storage.values.get(draftRecordKey(sessionKey))).toBe(JSON.stringify(sessionReplica));
        expect(storage.values.get(draftRecordKey(otherKey))).toBe(JSON.stringify(otherReplica));

        const otherBytes = storage.values.get(draftRecordKey(otherKey));
        const envelopeBytes = storage.values.get(scopeRecordKey);
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'typed in 0.3' } });
        expect(storage.values.get(draftRecordKey(otherKey))).toBe(otherBytes);
        expect(storage.values.get(scopeRecordKey)).toBe(envelopeBytes);
        const reopened = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        expect(requireComposerDraftDocument(reopened.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value).toBe('typed in 0.3');
        expect(requireComposerDraftDocument(reopened.getSessionDraftSnapshot(scope, otherAddress)?.document)?.composer.text.value).toBe('another 0.2 draft');
    });

    it.each([false, true])('exposes automatic persistence failures and clears the error after retry (sync=%s)', async (syncEnabled) => {
        const memory = createMemoryStorage();
        let fail = true;
        const storage = { ...memory, flush: async () => { if (fail) throw new Error('disk unavailable'); } };
        const remote = createRemote();
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), transport: remote.transport, syncEnabled });
        const notifications: string[] = [];
        repository.subscribeSessionDraft(scope, sessionAddress, () => {
            notifications.push(repository.getSessionDraftSnapshot(scope, sessionAddress)?.status ?? 'absent');
        });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'preserve across failed autosave' } });
        await vi.waitFor(() => expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'error', errorReason: 'storage',
        }));
        expect(repository.getExistingSessionDraftProjection(scope, 'session-a')?.status).toBe('error');
        expect(notifications).toContain('error');
        expect(remote.transport.mutate).not.toHaveBeenCalled();
        await expect(repository.flushSessionDraft({ scope, address: sessionAddress })).rejects.toThrow('disk unavailable');
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value).toBe('preserve across failed autosave');
        fail = false;
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'retry this edit' } });
        await vi.waitFor(() => expect(repository.getSessionDraftSnapshot(scope, sessionAddress)?.status).toBe(syncEnabled ? 'pending' : 'clean'));
        expect(repository.getExistingSessionDraftProjection(scope, 'session-a')?.status).toBe(syncEnabled ? 'pending' : 'clean');
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value).toBe('retry this edit');
    });
    it('does not reserialize unrelated large replicas when one draft changes', () => {
        const storage = createMemoryStorage();
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        const coldText = 'unchanged large document'.repeat(10_000);
        repository.writeExistingSessionDraft({ scope, sessionId: 'cold', patch: { text: coldText } });
        const stringify = JSON.stringify;
        const serializedSizes: number[] = [];
        const observed = vi.spyOn(JSON, 'stringify').mockImplementation((...args: Parameters<typeof JSON.stringify>) => {
            const result = stringify(...args);
            serializedSizes.push(result?.length ?? 0);
            return result;
        });
        try {
            repository.writeExistingSessionDraft({ scope, sessionId: 'hot', patch: { text: 'one keystroke' } });
        } finally {
            observed.mockRestore();
        }
        expect(serializedSizes.reduce((total, size) => total + size, 0)).toBeLessThan(coldText.length);
        expect(requireComposerDraftDocument(createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false })
            .getSessionDraftSnapshot(scope, { kind: 'session', sessionId: 'cold' })?.document)?.composer.text.value).toBe(coldText);
    });

    it('clears accepted currentness synchronously while awaiting browser durability', async () => {
        const memory = createMemoryStorage();
        let fail = false;
        const storage = {
            ...memory,
            prepare: async () => {},
            flush: async () => { if (fail) throw new Error('disk unavailable'); },
        };
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        await repository.ensureSessionDraftRepositoryHydrated(scope);
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'accepted' } });
        const currentness = repository.captureSessionDraftCurrentness({ scope, address: sessionAddress });
        fail = true;
        const clearing = repository.clearSessionDraftCurrentness({ scope, address: sessionAddress, currentness });
        const rejected = expect(clearing).rejects.toThrow('disk unavailable');
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value ?? '').toBe('');
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'next message' } });
        await rejected;
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value).toBe('next message');
        fail = false;
        await repository.flushSessionDraft({ scope, address: sessionAddress });
        expect(requireComposerDraftDocument(createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false })
            .getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value).toBe('next message');
    });

    it('prepares async storage and refuses a successful flush until local bytes are durable', async () => {
        const memory = createMemoryStorage();
        let prepared = false;
        let fail = true;
        const storage = {
            ...memory,
            getString: (key: string) => {
                if (!prepared) throw new Error('not prepared');
                return memory.getString(key);
            },
            prepare: async () => { prepared = true; },
            flush: async () => { if (fail) throw new Error('disk unavailable'); },
        };
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        await repository.ensureSessionDraftRepositoryHydrated(scope);
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'keep me' } });
        await expect(repository.flushSessionDraft({ scope, address: sessionAddress })).rejects.toThrow('disk unavailable');
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value).toBe('keep me');
        fail = false;
        expect(await repository.flushSessionDraft({ scope, address: sessionAddress })).toEqual({ status: 'local-only' });
    });

    it('rolls back a rejected synchronous persistence transaction without poisoning cached replicas', async () => {
        const memory = createMemoryStorage();
        let fail = false;
        const storage = { ...memory, set: (key: string, value: string) => {
            if (fail) throw new Error('quota');
            return memory.set(key, value);
        } };
        const cipher = plainCipher();
        const remote = createRemote({ revision: 1, createdAt: 1, updatedAt: 1,
            content: await cipher.seal(sessionAddress, createSessionDocument('before', uuid(1))) });
        const options = { storage, cipher, transport: remote.transport, syncEnabled: true };
        const repository = createSessionDraftRepository(options);
        await repository.materializeExact(scope, sessionAddress);
        remote.replaceCurrent({ revision: 2, createdAt: 1, updatedAt: 2,
            content: await cipher.seal(sessionAddress, createSessionDocument('rejected', uuid(2))) });
        fail = true;
        await expect(repository.ensureSessionDraftRepositoryHydrated(scope)).rejects.toThrow('quota');
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value).toBe('before');
        fail = false;
        repository.writeExistingSessionDraft({ scope, sessionId: 'other', patch: { text: 'unrelated' } });
        expect(requireComposerDraftDocument(createSessionDraftRepository(options).getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value).toBe('before');
    });
    it('stores duplicated draft text once and restores pending edits for a later flush', async () => {
        const storage = createMemoryStorage();
        const cipher = plainCipher();
        const remote = createRemote();
        const options = { storage, cipher, transport: remote.transport, syncEnabled: true, randomUUID: () => uuid(1) };
        const repository = createSessionDraftRepository(options);
        const text = 'large-draft-payload:'.repeat(10_000);
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text } });
        expect([...storage.values.values()][0].split(text).length - 1).toBe(1);
        const restored = createSessionDraftRepository(options);
        expect(requireComposerDraftDocument(restored.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value).toBe(text);
        expect(await restored.flushSessionDraft({ scope, address: sessionAddress })).toEqual({ status: 'clean' });
        expect([...storage.values.values()][0].split(text).length - 1).toBe(1);
        expect(requireComposerDraftDocument(createSessionDraftRepository(options).getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value).toBe(text);
    });

    it('reads the existing v1 replica document without losing pending mutation identity', async () => {
        const storage = createMemoryStorage();
        const document = createSessionDocument('legacy pending', uuid(8));
        storage.set('session-drafts-repository-v1:8:server-a9:account-a', JSON.stringify({ v: 1, replicas: {
            [canonicalSessionDraftAddressV1(sessionAddress)]: {
                address: sessionAddress, baseRevision: 'absent', baseRawDocument: null, localRawDocument: document,
                pendingFieldMutations: [{ path: { kind: 'composer', field: 'text' }, mutationId: uuid(8), intent: 'edit', baseMutationId: null, field: document.composer.text }],
                status: 'pending', conflict: null, createdAt: 1, updatedAt: 2, materialized: true, deleteWhenEmpty: false, localSupplement: {},
            },
        } }));
        const remote = createRemote();
        const repository = createSessionDraftRepository({ storage, cipher: plainCipher(), transport: remote.transport, syncEnabled: true });
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text).toEqual(document.composer.text);
        expect(await repository.flushSessionDraft({ scope, address: sessionAddress })).toEqual({ status: 'clean' });
    });
    it('persists local edits immediately and isolates Account/server scopes in local-only mode', async () => {
        const storage = createMemoryStorage();
        const repository = createSessionDraftRepository({
            storage,
            syncEnabled: false,
            cipher: plainCipher(),
            randomUUID: () => uuid(1),
            now: () => 10,
        });

        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'local text' } });
        await repository.flushSessionDraft({ scope, address: sessionAddress });

        const restored = createSessionDraftRepository({
            storage,
            syncEnabled: false,
            cipher: plainCipher(),
            randomUUID: () => uuid(2),
            now: () => 20,
        });
        expect(requireComposerDraftDocument(restored.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value).toBe('local text');
        expect(restored.getSessionDraftSnapshot({ serverId: 'server-b', accountId: 'account-a' }, sessionAddress)).toBeNull();
    });

    it('advances the repository-owned revision once per atomic document transaction, not for status or supplement writes', async () => {
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            syncEnabled: false,
            cipher: plainCipher(),
            randomUUID: (() => {
                let next = 3;
                return () => uuid(next++);
            })(),
            now: () => 10,
        });
        const address = { kind: 'newSession', draftId: uuid(2) } as const;

        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: {
                text: 'one',
                mentions: [{ id: 'm1' }],
                attachments: [{ a: 1, b: 2 }],
                authoring: { directory: '/workspace/a' },
            },
            materializationIntent: 'userEdit',
        });
        expect(repository.getSessionDraftSnapshot(scope, address)?.revision).toBe(1);

        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { attachments: [{ b: 2, a: 1 }] },
            materializationIntent: 'userEdit',
        });
        expect(repository.getSessionDraftSnapshot(scope, address)?.revision).toBe(1);

        repository.writeSessionDraftLocalSupplement({
            scope,
            address,
            patch: { launchUserAttemptId: 'attempt-a' },
        });
        await repository.flushSessionDraft({ scope, address });
        expect(repository.getSessionDraftSnapshot(scope, address)?.revision).toBe(1);

        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'two', authoring: { directory: '/workspace/b' } },
            materializationIntent: 'userEdit',
        });
        expect(repository.getSessionDraftSnapshot(scope, address)?.revision).toBe(2);
    });

    it('does not write or advance revision when a clean user write repeats the current values', async () => {
        const cipher = plainCipher();
        const address = { kind: 'newSession', draftId: uuid(303) } as const;
        const remote = createRemote(undefined, address);
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: (() => {
                let next = 304;
                return () => uuid(next++);
            })(),
            now: () => 10,
        });
        const patch = { text: 'unchanged', authoring: { directory: '/workspace/a' } } as const;
        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch,
            materializationIntent: 'userEdit',
        });
        await repository.flushSessionDraft({ scope, address });
        const revisionBeforeRepeat = repository.getSessionDraftSnapshot(scope, address)?.revision;
        const mutationsBeforeRepeat = vi.mocked(remote.transport.mutate).mock.calls.length;
        expect(repository.getSessionDraftSnapshot(scope, address)?.status).toBe('clean');
        expect(mutationsBeforeRepeat).toBe(1);

        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch,
            materializationIntent: 'userEdit',
        });
        expect(repository.getSessionDraftSnapshot(scope, address)?.status).toBe('clean');
        await repository.flushSessionDraft({ scope, address });

        expect(repository.getSessionDraftSnapshot(scope, address)?.revision).toBe(revisionBeforeRepeat);
        expect(vi.mocked(remote.transport.mutate)).toHaveBeenCalledTimes(mutationsBeforeRepeat);
    });

    it('writes a new-session execution target only through the V2 draft payload', async () => {
        const address = { kind: 'newSession', draftId: uuid(304) } as const;
        const remote = createRemote(undefined, address);
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher: plainCipher(),
            randomUUID: (() => {
                let next = 305;
                return () => uuid(next++);
            })(),
            now: () => 10,
        });

        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: {
                text: 'Run on machine A',
                authoring: {
                    executionTarget: {
                        kind: 'machine',
                        target: { serverId: 'home-a', machineId: 'machine-a' },
                    },
                },
            },
            materializationIntent: 'userEdit',
        });
        await repository.flushSessionDraft({ scope, address });

        const content = remote.readCurrent()?.content;
        expect(content).toMatchObject({ t: 'plain', v: { v: 2, address } });
        expect(content?.t).toBe('plain');
        if (content?.t !== 'plain') throw new Error('expected a plain draft fixture');
        expect(SessionDraftPrivatePayloadV1Schema.safeParse(content.v).success).toBe(false);
    });

    it('upgrades a released V1 new-session draft when the current writer adds a V2-only field', async () => {
        const address = { kind: 'newSession', draftId: uuid(316) } as const;
        const released = SessionDraftDocumentV1Schema.parse({
            v: 1,
            composer: {
                text: { mutationId: uuid(317), value: 'continue this draft' },
                mentions: { mutationId: uuid(318), value: [] },
                attachments: { mutationId: uuid(319), value: [] },
            },
            target: {
                kind: 'newSession',
                authoring: {
                    machineId: { mutationId: uuid(320), value: 'machine-a' },
                    serverId: { mutationId: uuid(321), value: 'home-a' },
                    directory: { mutationId: uuid(322), value: '/workspace' },
                },
            },
            extensions: {},
        });
        const remote = createRemote({
            revision: 1,
            content: { t: 'plain', v: { v: 1, address, document: released } },
            createdAt: 1,
            updatedAt: 1,
        }, address);
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher: plainCipher(),
            randomUUID: (() => {
                let next = 323;
                return () => uuid(next++);
            })(),
            now: () => 10,
        });
        await repository.materializeExact(scope, address);

        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: {
                authoring: {
                    executionTarget: {
                        kind: 'machine',
                        target: { serverId: 'home-a', machineId: 'machine-a' },
                    },
                },
            },
            materializationIntent: 'userEdit',
        });
        await repository.flushSessionDraft({ scope, address });

        const snapshot = repository.getSessionDraftSnapshot(scope, address);
        expect(snapshot?.document).toMatchObject({
            v: 2,
            composer: { text: { value: 'continue this draft' } },
            target: {
                kind: 'newSession',
                authoring: {
                    directory: { value: '/workspace' },
                    executionTarget: {
                        value: {
                            kind: 'machine',
                            target: { serverId: 'home-a', machineId: 'machine-a' },
                        },
                    },
                },
            },
        });
        if (snapshot?.document.target.kind !== 'newSession') throw new Error('expected new-session snapshot');
        expect(snapshot.document.target.authoring).not.toHaveProperty('machineId');
        expect(snapshot.document.target.authoring).not.toHaveProperty('serverId');
        expect(remote.readCurrent()?.content).toMatchObject({ t: 'plain', v: { v: 2 } });
    });

    it('does not record a mutation or revision when an authoring value is rejected by the canonical schema', async () => {
        const address = { kind: 'newSession', draftId: uuid(330) } as const;
        const remote = createRemote(undefined, address);
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher: plainCipher(),
            randomUUID: () => uuid(331),
            now: () => 10,
        });

        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: {
                authoring: {
                    executionTarget: { kind: 'machine', target: { serverId: '', machineId: '' } },
                } as never,
            },
            materializationIntent: 'userEdit',
        });
        await repository.flushSessionDraft({ scope, address });

        expect(repository.getSessionDraftSnapshot(scope, address)).toBeNull();
        expect(remote.transport.mutate).not.toHaveBeenCalled();
    });

    it('keeps V1-compatible current writer output readable by the exact released parser', async () => {
        const address = { kind: 'newSession', draftId: uuid(314) } as const;
        const remote = createRemote(undefined, address);
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher: plainCipher(),
            randomUUID: (() => {
                let next = 315;
                return () => uuid(next++);
            })(),
            now: () => 10,
        });

        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'released reader', authoring: { directory: '/workspace' } },
            materializationIntent: 'userEdit',
        });
        await repository.flushSessionDraft({ scope, address });

        const content = remote.readCurrent()?.content;
        expect(content?.t).toBe('plain');
        if (content?.t !== 'plain') throw new Error('expected a plain draft fixture');
        expect(SessionDraftPrivatePayloadV1Schema.parse(content.v)).toEqual(content.v);
    });

    it.each(['seeded', 'launchInterrupted'] as const)('materializes and flushes an explicitly %s empty new-session draft', async (materializationIntent) => {
        const cipher = plainCipher();
        const address = { kind: 'newSession', draftId: uuid(materializationIntent === 'seeded' ? 310 : 311) } as const;
        const remote = createRemote(undefined, address);
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: (() => {
                let next = 312;
                return () => uuid(next++);
            })(),
            now: () => 10,
        });

        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: '' },
            materializationIntent,
        });
        await repository.flushSessionDraft({ scope, address });

        expect(repository.getSessionDraftSnapshot(scope, address)).toMatchObject({ materialized: true });
        expect(vi.mocked(remote.transport.mutate)).toHaveBeenCalledTimes(1);
    });

    it('keeps the attempt of a start sent without a message, also from an opener that only set its context', async () => {
        const storage = createMemoryStorage();
        for (const opened of [false, true]) {
            const draftId = uuid(opened ? 331 : 330);
            const patch = { authoring: { directory: '/work' } };
            const repository = createSessionDraftRepository({ storage, syncEnabled: false, cipher: plainCipher(), now: () => 10 });
            if (opened) repository.writeNewSessionDraft({ scope, draftId, patch, materializationIntent: 'seededContext' });

            repository.writeNewSessionDraft({ scope, draftId, patch, materializationIntent: 'launchInterrupted' });
            const address = { kind: 'newSession', draftId } as const;
            repository.captureSessionDraftLaunchCurrentness({ scope, address, userAttemptId: 'attempt' });

            const reloaded = createSessionDraftRepository({ storage, syncEnabled: false, cipher: plainCipher(), now: () => 20 });
            expect(reloaded.getSessionDraftSnapshot(scope, address)?.localSupplement.launchUserAttemptId).toBe('attempt');

            // Once its Session exists, nothing of it stays among the drafts.
            const currentness = reloaded.readSessionDraftLaunchCurrentness({ scope, address, userAttemptId: 'attempt' });
            await reloaded.clearSessionDraftCurrentness({ scope, address, currentness: currentness! });
            expect(reloaded.getSessionDraftSnapshot(scope, address)).toBeNull();
        }
    });

    it('keeps an opened composer out of the drafts until the user writes content', async () => {
        // Opening New Session resolves and autosaves its configuration (Machine,
        // folder, permission) before the user types anything. That must not
        // create, sync or list a draft: the dev account collected dozens of empty
        // "Untitled draft" / folder-only rows this way.
        const address = { kind: 'newSession', draftId: uuid(320) } as const;
        const remote = createRemote(undefined, address);
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher: plainCipher(),
            now: () => 10,
        });

        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { authoring: { directory: '/home/user', permissionMode: 'default' } },
            materializationIntent: 'userEdit',
        });
        await repository.flushSessionDraft({ scope, address });

        expect(repository.getSessionDraftSnapshot(scope, address)).toBeNull();
        expect(repository.listNewSessionDraftProjections(scope)).toEqual([]);
        expect(vi.mocked(remote.transport.mutate)).not.toHaveBeenCalled();

        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'List the files', authoring: { directory: '/home/user' } },
            materializationIntent: 'userEdit',
        });
        expect(repository.listNewSessionDraftProjections(scope)
            .map((draft) => [draft.draftId, isNewSessionDraftListed(draft)])).toEqual([[address.draftId, true]]);
    });

    it.each(['title', 'identity', 'guide'] as const)('lists a %s-only draft after another client reads its synchronized document', async kind => {
        const address = { kind: 'newSession' as const, draftId: uuid(322) };
        const remote = createRemote(undefined, address);
        const options = { transport: remote.transport, syncEnabled: true, cipher: plainCipher() };
        const repository = createSessionDraftRepository({ ...options, storage: createMemoryStorage() });
        repository.writeNewSessionDraft({ scope, draftId: address.draftId, materializationIntent: 'seeded', patch: {
            authoring: {
                sessionName: kind === 'title' ? 'Release captain' : null,
                initialSessionFacts: kind === 'identity' ? { bot: { kind: 'bot' }, createdAsBot: true } : null,
                promptStack: kind === 'guide' ? [{ id: 'session.instructions',
                    ref: { kind: 'doc', serverId: scope.serverId, artifactId: 'guide-doc' },
                    enabled: true, required: true, placement: 'system_append' }] : null,
            },
        } });
        expect(await repository.flushSessionDraft({ scope, address })).toEqual({ status: 'clean' });
        const restored = createSessionDraftRepository({ ...options, storage: createMemoryStorage() });
        await restored.materializeExact(scope, address);
        const rows = restored.listNewSessionDraftProjections(scope);
        expect(rows).toHaveLength(1);
        expect(rows.map(isNewSessionDraftListed)).toEqual([true]);
        expect(restored.getSessionDraftSnapshot(scope, address)?.localSupplement.newSessionLocalState).toBeUndefined();
    });

    it('keeps the projection object of a draft that did not change when another draft is edited', () => {
        const first = { kind: 'newSession', draftId: uuid(401) } as const;
        const second = { kind: 'newSession', draftId: uuid(402) } as const;
        let now = 10;
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: createRemote(undefined, first).transport,
            syncEnabled: false,
            cipher: plainCipher(),
            now: () => now,
        });
        repository.writeNewSessionDraft({ scope, draftId: first.draftId, patch: { text: 'First draft' }, materializationIntent: 'userEdit' });
        repository.writeNewSessionDraft({ scope, draftId: second.draftId, patch: { text: 'Second draft' }, materializationIntent: 'userEdit' });
        const before = repository.listNewSessionDraftProjections(scope);
        const secondBefore = before.find((draft) => draft.draftId === second.draftId);

        now = 20;
        repository.writeNewSessionDraft({ scope, draftId: first.draftId, patch: { text: 'First draft, edited' }, materializationIntent: 'userEdit' });
        const after = repository.listNewSessionDraftProjections(scope);

        // Every list row renders from one of these objects: an edit to one draft must not hand
        // every other row a new object, or the whole drafts section re-renders on each keystroke
        // and on every repository notification.
        expect(after.find((draft) => draft.draftId === second.draftId)).toBe(secondBefore);
        expect(after.find((draft) => draft.draftId === first.draftId)).not.toBe(before.find((draft) => draft.draftId === first.draftId));
    });

    it('never lists a stored new-session draft that holds no user content', () => {
        const address = { kind: 'newSession', draftId: uuid(321) } as const;
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: createRemote(undefined, address).transport,
            syncEnabled: true,
            cipher: plainCipher(),
            now: () => 10,
        });
        // An explicitly seeded draft is kept (its route reads it), but a folder
        // alone is not something to list among the user's drafts.
        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { authoring: { directory: '/home/user' } },
            materializationIntent: 'seeded',
        });
        expect(repository.getSessionDraftSnapshot(scope, address)).toMatchObject({ materialized: true });
        expect(repository.listNewSessionDraftProjections(scope).map(isNewSessionDraftListed)).toEqual([false]);

        repository.writeNewSessionDraft({ scope, draftId: address.draftId, patch: { text: 'now it is a draft' }, materializationIntent: 'userEdit' });
        expect(repository.listNewSessionDraftProjections(scope).map(isNewSessionDraftListed)).toEqual([true]);
    });

    it('keeps submission-time field revisions when launch custody is stored after newer edits', () => {
        const storage = createMemoryStorage();
        const address = { kind: 'newSession', draftId: uuid(7) } as const;
        let nextId = 20;
        const repository = createSessionDraftRepository({
            storage,
            syncEnabled: false,
            cipher: plainCipher(),
            randomUUID: () => uuid(nextId++),
            now: () => 10,
        });
        repository.writeNewSessionDraft({ scope, draftId: address.draftId, patch: { text: 'submitted' }, materializationIntent: 'userEdit' });
        const submitted = repository.captureSessionDraftCurrentness({ scope, address });
        repository.writeNewSessionDraft({ scope, draftId: address.draftId, patch: { text: 'newer edit during preparation' }, materializationIntent: 'userEdit' });
        const capture = { scope, address, userAttemptId: 'attempt-a', currentness: submitted };
        repository.captureSessionDraftLaunchCurrentness(capture);
        // Retrying the same launch cannot adopt the current live draft instead.
        repository.captureSessionDraftLaunchCurrentness({ scope, address, userAttemptId: 'attempt-a' });
        const restored = createSessionDraftRepository({ storage, syncEnabled: false, cipher: plainCipher() });
        const launch = restored.readSessionDraftLaunchCurrentness({ scope, address, userAttemptId: 'attempt-a' });
        expect(launch).toEqual(submitted);
        restored.clearSessionDraftCurrentnessLocal({ scope, address, currentness: launch! });
        expect(requireComposerDraftDocument(restored.getSessionDraftSnapshot(scope, address)?.document)?.composer.text?.value).toBe('newer edit during preparation');
    });

    it.each(['clean', 'pending'] as const)('retains Project setup origin added during a synchronized read of a %s draft', async (state) => {
        const address = { kind: 'newSession', draftId: uuid(1012) } as const;
        const storage = createMemoryStorage();
        const cipher = createSessionDraftCipher({ accountStorage: createSessionDraftAccountStorageFixture('plain'),
            getSessionContext: () => null, randomBytes: length => new Uint8Array(length) });
        const remote = createRemote(undefined, address);
        const options = { storage, cipher, transport: remote.transport, syncEnabled: true };
        const repository = createSessionDraftRepository(options);
        repository.writeNewSessionDraft({ scope, draftId: address.draftId,
            patch: { text: 'Seeded setup prompt', authoring: { directory: '/original' } }, materializationIntent: 'seeded' });
        await repository.flushSessionDraft({ scope, address });
        const otherDevice = createSessionDraftRepository({ ...options, storage: createMemoryStorage() });
        await otherDevice.materializeExact(scope, address);
        otherDevice.writeNewSessionDraft({ scope, draftId: address.draftId,
            patch: { authoring: { directory: '/synced' } }, materializationIntent: 'userEdit' });
        await otherDevice.flushSessionDraft({ scope, address });

        const entered = createDeferred<void>();
        const release = createDeferred<void>();
        const read = vi.mocked(remote.transport.read).getMockImplementation();
        if (!read) throw new Error('Missing transport read boundary');
        vi.mocked(remote.transport.read).mockImplementationOnce(async (...args) => {
            const response = await read(...args);
            entered.resolve();
            await release.promise;
            return response;
        });
        const hydration = repository.materializeExact(scope, address);
        await entered.promise;
        const origin = { kind: 'project', accountId: scope.accountId, page: 'scripts',
            workspace: { serverId: scope.serverId, workspaceId: 'project', machineId: 'machine', rootPath: '/original' } } as const;
        try {
            if (state === 'pending') repository.writeNewSessionDraft({ scope, draftId: address.draftId,
                patch: { text: 'Replacement setup prompt' }, materializationIntent: 'userEdit' });
            repository.writeSessionDraftLocalSupplement({ scope, address,
                patch: { newSessionLocalState: { selectedSecretId: null, authoringOrigin: origin } } });
        } finally { release.resolve(); }
        await hydration;
        const reopened = createSessionDraftRepository(options).getSessionDraftSnapshot(scope, address);
        expect(reopened?.localSupplement.newSessionLocalState?.authoringOrigin).toEqual(origin);
        expect(requireComposerDraftDocument(reopened?.document)?.composer.text.value)
            .toBe(state === 'pending' ? 'Replacement setup prompt' : 'Seeded setup prompt');
        expect(getSessionDraftDocumentField(reopened?.document ?? null, { kind: 'authoring', fieldId: 'directory' })?.value).toBe('/synced');
        expect(JSON.stringify(remote.readCurrent()?.content)).not.toContain('authoringOrigin');
    });

    it('persists launch currentness and device-local New Session state only in the local supplement', () => {
        const storage = createMemoryStorage();
        const address = { kind: 'newSession', draftId: uuid(7) } as const;
        const repository = createSessionDraftRepository({
            storage,
            syncEnabled: false,
            cipher: plainCipher(),
            randomUUID: () => uuid(8),
            now: () => 10,
        });
        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'launch me' },
            materializationIntent: 'userEdit',
        });
        repository.writeSessionDraftLocalSupplement({
            scope,
            address,
            patch: {
                newSessionLocalState: {
                    entryIntent: 'automation',
                    selectedSecretId: 'secret-a',
                    selectedSecretIdByProfileIdByEnvVarName: null,
                    sessionOnlySecretValueEncByProfileIdByEnvVarName: null,
                    sessionConfigOptionOverrides: null,
                    backendNewSessionOptionStateByTargetKey: null,
                    windowsRemoteSessionLaunchModeOverride: null,
                },
            },
        });
        const launchCurrentness = repository.captureSessionDraftLaunchCurrentness({
            scope,
            address,
            userAttemptId: 'attempt-a',
        });

        const restored = createSessionDraftRepository({
            storage,
            syncEnabled: false,
            cipher: plainCipher(),
            randomUUID: () => uuid(9),
            now: () => 20,
        });
        expect(restored.getSessionDraftSnapshot(scope, address)?.localSupplement).toEqual({
            launchUserAttemptId: 'attempt-a',
            launchCurrentnessCapture: { userAttemptId: 'attempt-a', currentness: launchCurrentness },
            newSessionLocalState: {
                entryIntent: 'automation',
                selectedSecretId: 'secret-a',
                selectedSecretIdByProfileIdByEnvVarName: null,
                sessionOnlySecretValueEncByProfileIdByEnvVarName: null,
                sessionConfigOptionOverrides: null,
                backendNewSessionOptionStateByTargetKey: null,
                windowsRemoteSessionLaunchModeOverride: null,
            },
        });
        expect(restored.readSessionDraftLaunchCurrentness({ scope, address, userAttemptId: 'attempt-a' })).toEqual(launchCurrentness);
    });

    it('preserves the immutable create anchor and concrete Account and Session invitations with the same retry IDs after reload', () => {
        const storage = createMemoryStorage();
        const address = { kind: 'newDiscussion' } as const;
        const cipher = createSessionDraftCipher({ accountStorage: createSessionDraftAccountStorageFixture('plain'),
            getSessionContext: () => { throw new Error('No Session is required'); }, randomBytes: length => new Uint8Array(length) });
        const repository = createSessionDraftRepository({ storage, syncEnabled: false, cipher });
        repository.writeDiscussionSessionDraft({ scope, address, patch: { text: 'same question', title: 'same title' } });
        const attempt = { kind: 'create' as const, creationLocalId: 'create-local', messageLocalId: 'message-local',
            anchor: { kind: 'session' as const, sessionId: 'source-session', messageId: 'source-message' },
            participants: [{ kind: 'account' as const, accountId: 'invited-account' },
                { kind: 'session' as const, sessionId: 'resolved-session' }],
            currentness: repository.captureSessionDraftCurrentness({ scope, address }) };
        repository.writeSessionDraftLocalSupplement({ scope, address, patch: { discussionMutationAttempt: attempt } });

        const restored = createSessionDraftRepository({ storage, syncEnabled: false, cipher });
        expect(restored.getSessionDraftSnapshot(scope, address)?.localSupplement.discussionMutationAttempt).toEqual(attempt);
    });

    it('persists a Discussion retry identity in the existing local draft supplement across reload', () => {
        const storage = createMemoryStorage();
        const address = { kind: 'discussion', discussionId: 'discussion-a' } as const;
        const repository = createSessionDraftRepository({
            storage,
            syncEnabled: false,
            cipher: plainCipher(),
            randomUUID: () => uuid(30),
            now: () => 10,
        });
        repository.writeDiscussionSessionDraft({
            scope,
            address,
            patch: { text: 'retry this exact message', mentions: [] },
        });
        const currentness = repository.captureSessionDraftCurrentness({ scope, address });
        repository.writeSessionDraftLocalSupplement({
            scope,
            address,
            patch: {
                discussionMutationAttempt: {
                    kind: 'post',
                    discussionId: address.discussionId,
                    localId: 'post-local-a',
                    currentness,
                },
            },
        });

        const [key, raw] = [...storage.values.entries()][0]!;
        const replica = JSON.parse(raw) as { localSupplement: { discussionMutationAttempt: { currentness: { address: Record<string, unknown> } } } };
        replica.localSupplement.discussionMutationAttempt.currentness.address.retired = true;
        storage.values.set(key, JSON.stringify(replica));

        const restored = createSessionDraftRepository({ storage, syncEnabled: false, cipher: plainCipher() });
        expect(restored.getSessionDraftSnapshot(scope, address)?.localSupplement.discussionMutationAttempt).toEqual({
            kind: 'post',
            discussionId: address.discussionId,
            localId: 'post-local-a',
            currentness,
        });
        expect(requireComposerDraftDocument(restored.getSessionDraftSnapshot(scope, address)?.document)?.composer.text.value)
            .toBe('retry this exact message');
    });

    it('rebases distinct-field edits and preserves unknown extension fields', async () => {
        const cipher = plainCipher();
        const baseDocument: ExistingSessionDraftDocument = {
            v: 1,
            composer: {
                text: { mutationId: uuid(10), value: 'base' },
                mentions: { mutationId: uuid(11), value: [] },
                attachments: { mutationId: uuid(12), value: [] },
            },
            target: { kind: 'session', routing: {
                recipient: { mutationId: uuid(13), value: null },
                agentContinuation: { mutationId: uuid(14), value: null },
                executionRunDelivery: { mutationId: uuid(15), value: null },
            } },
            extensions: { futurePlugin: { futureField: { mutationId: uuid(16), value: { future: true } } } },
        };
        const remoteDocument = structuredClone(baseDocument);
        remoteDocument.target.routing.recipient = { mutationId: uuid(17), value: { kind: 'user', userId: 'u2' } };
        const remote = createRemote({
            revision: 1,
            content: await cipher.seal(sessionAddress, baseDocument),
            createdAt: 1,
            updatedAt: 1,
        });
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => uuid(18),
            now: () => 3,
        });
        await repository.materializeExact(scope, sessionAddress);
        remote.replaceCurrent({
            revision: 2,
            content: await cipher.seal(sessionAddress, remoteDocument),
            createdAt: 1,
            updatedAt: 2,
        });

        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'mine' } });
        await repository.flushSessionDraft({ scope, address: sessionAddress });

        const snapshot = repository.getSessionDraftSnapshot(scope, sessionAddress)!;
        expect(snapshot.status).toBe('clean');
        expect(requireComposerDraftDocument(snapshot.document).composer.text.value).toBe('mine');
        if (snapshot.document.v !== 1 || snapshot.document.target.kind !== 'session') {
            throw new Error('expected an existing-session V1 snapshot');
        }
        expect(snapshot.document.target.routing.recipient.value).toEqual({ kind: 'user', userId: 'u2' });
        expect(snapshot.document.extensions.futurePlugin.futureField.value).toEqual({ future: true });
    });

    it('stays pending after one immediate rebase retry loses another CAS race', async () => {
        const cipher = plainCipher();
        const baseDocument = createSessionDocument('base', uuid(190));
        let revision = 1;
        const transport: SessionDraftRepositoryTransport = {
            read: vi.fn(async () => ({
                status: 'present' as const,
                record: {
                    address: sessionAddress,
                    revision: 1,
                    content: await cipher.seal(sessionAddress, baseDocument),
                    createdAt: 1,
                    updatedAt: 1,
                },
            })),
            list: vi.fn(async () => ({ items: [], nextAfter: undefined })),
            mutate: vi.fn(async () => {
                revision += 1;
                const current = structuredClone(baseDocument);
                current.target.routing.agentContinuation = { mutationId: uuid(190 + revision), value: { revision } };
                return {
                    status: 'conflict' as const,
                    current: {
                        address: sessionAddress,
                        revision,
                        content: await cipher.seal(sessionAddress, current),
                        createdAt: 1,
                        updatedAt: revision,
                    },
                };
            }),
        };
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => uuid(199),
            now: () => 2,
        });
        await repository.materializeExact(scope, sessionAddress);
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'mine' } });

        expect(await repository.flushSessionDraft({ scope, address: sessionAddress })).toEqual({ status: 'pending' });
        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)?.status).toBe('pending');
        expect(transport.mutate).toHaveBeenCalledTimes(2);
    });

    describe('one device never conflicts with its own saves', () => {
        const mention = { kind: 'attachment', ref: `attachment:${uuid(971)}`, start: 10, end: 20, label: 'note.txt' };
        const address = sessionAddress;

        /** One browser: its storage outlives a reload. `loseAnswers` commits a save and drops the reply. */
        function createDevice() {
            const cipher = plainCipher();
            const storage = createMemoryStorage();
            const remote = createRemote();
            let next = 5000;
            const network = { refuseSaves: false, loseAnswers: false, hold: null as ReturnType<typeof createDeferred<void>> | null };
            const transport: SessionDraftRepositoryTransport = { ...remote.transport, mutate: async (input) => {
                if (network.refuseSaves) throw new HappyError('connection lost', true, { status: 503 });
                const answer = await remote.transport.mutate(input);
                await network.hold?.promise;
                if (network.loseAnswers) throw new HappyError('connection lost', true, { status: 503 });
                return answer;
            } };
            const open = () => createSessionDraftRepository({ storage, transport, cipher, syncEnabled: true,
                randomUUID: () => uuid(next += 1), now: () => next });
            const savedComposer = () => {
                const content = remote.readCurrent()?.content;
                return content?.t === 'plain' ? requireComposerDraftDocument(content.v.document).composer : null;
            };
            return { cipher, remote, network, open, savedComposer };
        }
        const write = (repository: ReturnType<typeof createSessionDraftRepository>,
            patch: Parameters<typeof repository.writeExistingSessionDraft>[0]['patch']) =>
            repository.writeExistingSessionDraft({ scope, sessionId: address.sessionId, patch });

        it('keeps a file attached while the text was still being saved, across a reload', async () => {
            const device = createDevice();
            const page = device.open();
            device.network.hold = createDeferred<void>();
            write(page, { text: 'Read this ' });
            const saving = page.flushSessionDraft({ scope, address });
            await vi.waitFor(() => expect(device.savedComposer()?.text.value).toBe('Read this '));
            write(page, { mentions: [mention] });
            device.network.hold.resolve();
            await saving;

            const reloaded = device.open();
            await reloaded.materializeExact(scope, address);
            expect(reloaded.getSessionDraftSnapshot(scope, address)?.conflict).toBeNull();
            expect(await reloaded.flushSessionDraft({ scope, address })).toEqual({ status: 'clean' });
            expect(device.savedComposer()).toMatchObject({ text: { value: 'Read this ' }, mentions: { value: [mention] } });
        });

        it.each([{ reload: false }, { reload: true }])('keeps what was typed after a save whose answer was lost: %j', async ({ reload }) => {
            const device = createDevice();
            let page = device.open();
            device.network.loseAnswers = true;
            write(page, { text: 'Read' });
            expect(await page.flushSessionDraft({ scope, address })).toMatchObject({ status: 'offline' });
            write(page, { text: 'Read this', mentions: [mention] });
            device.network.loseAnswers = false;
            if (reload) {
                page = device.open();
                await page.materializeExact(scope, address);
            }
            expect(await page.flushSessionDraft({ scope, address })).toEqual({ status: 'clean' });
            expect(page.getSessionDraftSnapshot(scope, address)?.conflict).toBeNull();
            expect(device.savedComposer()).toMatchObject({ text: { value: 'Read this' }, mentions: { value: [mention] } });
        });

        it('stays without a conflict when the page reloads twice before the next save gets through', async () => {
            const device = createDevice();
            let page = device.open();
            device.network.loseAnswers = true;
            write(page, { text: 'Read' });
            await page.flushSessionDraft({ scope, address });
            write(page, { text: 'Read this', mentions: [mention] });
            device.network.loseAnswers = false;
            device.network.refuseSaves = true;
            for (let reload = 1; reload <= 2; reload++) {
                page = device.open();
                await page.materializeExact(scope, address);
                expect(page.getSessionDraftSnapshot(scope, address)?.conflict).toBeNull();
            }
            device.network.refuseSaves = false;
            expect(await page.flushSessionDraft({ scope, address })).toEqual({ status: 'clean' });
            expect(device.savedComposer()).toMatchObject({ text: { value: 'Read this' }, mentions: { value: [mention] } });
        });

        it('keeps the next message when the answer to clearing the sent one was lost', async () => {
            const device = createDevice();
            const page = device.open();
            write(page, { text: 'First' });
            await page.flushSessionDraft({ scope, address });
            device.network.loseAnswers = true;
            await page.clearSessionDraftCurrentness({ scope, address, currentness: page.captureSessionDraftCurrentness({ scope, address })! });
            expect(device.remote.readCurrent()?.content).toBeNull();
            write(page, { text: 'Second' });
            device.network.loseAnswers = false;
            expect(await page.flushSessionDraft({ scope, address })).toEqual({ status: 'clean' });
            expect(device.savedComposer()?.text.value).toBe('Second');
        });

        it('does not bring a sent message back when the answer to saving it was lost', async () => {
            const device = createDevice();
            const page = device.open();
            device.network.loseAnswers = true;
            write(page, { text: 'Sent' });
            await page.flushSessionDraft({ scope, address });
            device.network.loseAnswers = false;
            await page.clearSessionDraftCurrentness({ scope, address, currentness: page.captureSessionDraftCurrentness({ scope, address })! });
            expect(page.getSessionComposerDraftSnapshot(scope, address)?.composer.text.value ?? '').toBe('');
            expect(device.remote.readCurrent()?.content).toBeNull();
        });

        it('still shows both versions when another device saved after the lost answer', async () => {
            const device = createDevice();
            const page = device.open();
            device.network.loseAnswers = true;
            write(page, { text: 'Read' });
            await page.flushSessionDraft({ scope, address });
            write(page, { text: 'Read this' });
            device.network.loseAnswers = false;
            device.remote.replaceCurrent({ revision: 1, createdAt: 1, updatedAt: 2,
                content: await device.cipher.seal(address, createSessionDocument('From the phone', uuid(972))) });
            expect(await page.flushSessionDraft({ scope, address })).toEqual({ status: 'conflict' });
            expect(page.getSessionDraftSnapshot(scope, address)?.conflict).toMatchObject({
                fields: [{ fieldId: 'composer.text', mine: 'Read this', synced: 'From the phone' }],
            });
        });
    });

    describe('a message and its references are one choice', () => {
        const run = 'run-key';
        const mentionOf = (name: string, start: number) => ({ kind: 'attachment', ref: `attachment:${name}`, start, end: start + name.length, label: name });
        const mine = { text: 'Read mine.txt first', mentions: [mentionOf('mine.txt', 5)] };
        const theirs = { text: 'Later, read theirs.txt', mentions: [mentionOf('theirs.txt', 12)] };
        /** The Session's own composer, and a Run composer kept beside it under its own key. */
        const composers = [
            { composer: 'Session', textId: 'composer.text',
                patch: (value: typeof mine) => value,
                read: (document: SessionDraftDocumentV2) => {
                    const composer = requireComposerDraftDocument(document).composer;
                    return { text: composer.text.value, mentions: composer.mentions.value };
                } },
            { composer: 'Run', textId: `extensions.happier.executionRunLauncherV1:${run}:text`,
                patch: (value: typeof mine) => ({ executionRunLauncher: { key: run, patch: value } }),
                read: (document: SessionDraftDocumentV2) => Object.fromEntries((['text', 'mentions'] as const).map((field) => [field,
                    getSessionDraftDocumentField(document, executionRunLauncherDraftFieldPath(run, field))?.value])) },
        ];

        async function conflicted(composer: (typeof composers)[number]) {
            const cipher = plainCipher();
            const remote = createRemote();
            let next = 7000;
            const device = () => createSessionDraftRepository({ storage: createMemoryStorage(), transport: remote.transport, cipher,
                syncEnabled: true, randomUUID: () => uuid(next += 1), now: () => next });
            const [here, there] = [device(), device()];
            const write = (repository: typeof here, value: typeof mine) => repository.writeExistingSessionDraft({
                scope, sessionId: sessionAddress.sessionId, patch: composer.patch(value) });
            write(here, { text: 'Read', mentions: [] });
            await here.flushSessionDraft({ scope, address: sessionAddress });
            await there.materializeExact(scope, sessionAddress);
            write(there, theirs);
            await there.flushSessionDraft({ scope, address: sessionAddress });
            write(here, mine);
            expect(await here.flushSessionDraft({ scope, address: sessionAddress })).toEqual({ status: 'conflict' });
            return { here, remote };
        }

        it.each(composers.flatMap((composer) => (['keepDevice', 'useSynced'] as const).map((action) => ({ ...composer, action }))))(
            'asks once and keeps the text with its own references: $composer, $action', async ({ action, ...composer }) => {
                const { here, remote } = await conflicted(composer);
                expect(here.getSessionDraftSnapshot(scope, sessionAddress)?.conflict?.fields.map((field) => field.fieldId)).toEqual([composer.textId]);
                await here.resolveSessionDraftConflict({ scope, address: sessionAddress, fieldId: composer.textId, action });
                const chosen = action === 'keepDevice' ? mine : theirs;
                expect(here.getSessionDraftSnapshot(scope, sessionAddress)?.conflict).toBeNull();
                expect(composer.read(here.getSessionDraftSnapshot(scope, sessionAddress)!.document)).toEqual(chosen);
                expect(await here.flushSessionDraft({ scope, address: sessionAddress })).toEqual({ status: 'clean' });
                const saved = remote.readCurrent()?.content;
                if (saved?.t !== 'plain') throw new Error('expected a plain saved draft');
                expect(composer.read(saved.v.document)).toEqual(chosen);
            });

        it.each(['keepDevice', 'useSynced'] as const)('keeps them together when only the text was still waiting: %s', async (action) => {
            const cipher = plainCipher();
            const storage = createMemoryStorage();
            const saved = createSessionDocument('Read mine.txt', uuid(980));
            saved.composer.mentions = { mutationId: uuid(981), value: mine.mentions };
            const remote = createRemote({ revision: 1, content: await cipher.seal(sessionAddress, saved), createdAt: 1, updatedAt: 1 });
            let next = 7500;
            const here = createSessionDraftRepository({ storage, transport: remote.transport, cipher, syncEnabled: true,
                randomUUID: () => uuid(next += 1), now: () => next });
            await here.materializeExact(scope, sessionAddress);
            here.writeExistingSessionDraft({ scope, sessionId: sessionAddress.sessionId, patch: { text: mine.text } });
            const other = createSessionDocument(theirs.text, uuid(982));
            other.composer.mentions = { mutationId: uuid(983), value: theirs.mentions };
            remote.replaceCurrent({ revision: 2, content: await cipher.seal(sessionAddress, other), createdAt: 1, updatedAt: 2 });
            await here.flushSessionDraft({ scope, address: sessionAddress });
            await here.resolveSessionDraftConflict({ scope, address: sessionAddress, fieldId: 'composer.text', action });
            const composer = requireComposerDraftDocument(here.getSessionDraftSnapshot(scope, sessionAddress)!.document).composer;
            expect({ text: composer.text.value, mentions: composer.mentions.value }).toEqual(action === 'keepDevice' ? mine : theirs);
        });
    });

    it('retains same-field concurrent values as an explicit reload-durable conflict', async () => {
        const cipher = plainCipher();
        const baseDocument = createSessionDocument('base', uuid(20));
        const remoteDocument = createSessionDocument('theirs', uuid(21));
        const remote = createRemote({
            revision: 1,
            content: await cipher.seal(sessionAddress, baseDocument),
            createdAt: 1,
            updatedAt: 1,
        });
        const storage = createMemoryStorage();
        const repository = createSessionDraftRepository({
            storage,
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => uuid(22),
            now: () => 3,
        });
        await repository.materializeExact(scope, sessionAddress);
        remote.replaceCurrent({
            revision: 2,
            content: await cipher.seal(sessionAddress, remoteDocument),
            createdAt: 1,
            updatedAt: 2,
        });

        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'mine' } });
        await repository.flushSessionDraft({ scope, address: sessionAddress });
        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'conflict',
            conflict: { fields: [{ fieldId: 'composer.text', mine: 'mine', synced: 'theirs' }] },
        });

        const restored = createSessionDraftRepository({
            storage,
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => uuid(23),
            now: () => 4,
        });
        expect(restored.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'conflict',
            document: { composer: { text: { value: 'mine' } } },
            conflict: { fields: [{ fieldId: 'composer.text', mine: 'mine', synced: 'theirs' }] },
        });
        await restored.resolveSessionDraftConflict({ scope, address: sessionAddress, fieldId: 'composer.text', action: 'keepDevice' });
        expect(await restored.flushSessionDraft({ scope, address: sessionAddress })).toEqual({ status: 'clean' });
        expect(requireComposerDraftDocument(restored.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value).toBe('mine');
    });

    it('uses the synced value and clears the selected field conflict without writing it back', async () => {
        const cipher = plainCipher();
        const baseDocument = createSessionDocument('base', uuid(200));
        const remoteDocument = createSessionDocument('synced', uuid(201));
        const remote = createRemote({
            revision: 1,
            content: await cipher.seal(sessionAddress, baseDocument),
            createdAt: 1,
            updatedAt: 1,
        });
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => uuid(202),
            now: () => 3,
        });
        await repository.materializeExact(scope, sessionAddress);
        remote.replaceCurrent({
            revision: 2,
            content: await cipher.seal(sessionAddress, remoteDocument),
            createdAt: 1,
            updatedAt: 2,
        });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'mine' } });
        await repository.flushSessionDraft({ scope, address: sessionAddress });
        const writesBeforeResolution = vi.mocked(remote.transport.mutate).mock.calls.length;

        await repository.resolveSessionDraftConflict({
            scope,
            address: sessionAddress,
            fieldId: 'composer.text',
            action: 'useSynced',
        });

        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'clean',
            conflict: null,
            document: { composer: { text: { mutationId: uuid(201), value: 'synced' } } },
        });
        expect(vi.mocked(remote.transport.mutate)).toHaveBeenCalledTimes(writesBeforeResolution);
    });

    it('retokens Keep device and CAS-writes it against the current synced revision', async () => {
        const cipher = plainCipher();
        const baseDocument = createSessionDocument('base', uuid(210));
        const remoteDocument = createSessionDocument('synced', uuid(211));
        const remote = createRemote({
            revision: 1,
            content: await cipher.seal(sessionAddress, baseDocument),
            createdAt: 1,
            updatedAt: 1,
        });
        const generated = [uuid(212), uuid(213), uuid(214), uuid(215), uuid(216), uuid(217), uuid(218)];
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => generated.shift() ?? uuid(219),
            now: () => 3,
        });
        await repository.materializeExact(scope, sessionAddress);
        remote.replaceCurrent({
            revision: 2,
            content: await cipher.seal(sessionAddress, remoteDocument),
            createdAt: 1,
            updatedAt: 2,
        });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'mine' } });
        await repository.flushSessionDraft({ scope, address: sessionAddress });
        const mineBeforeResolution = requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, sessionAddress)!.document).composer.text.mutationId;

        await repository.resolveSessionDraftConflict({
            scope,
            address: sessionAddress,
            fieldId: 'composer.text',
            action: 'keepDevice',
        });

        const snapshot = repository.getSessionDraftSnapshot(scope, sessionAddress)!;
        expect(snapshot).toMatchObject({
            status: 'clean',
            conflict: null,
            document: { composer: { text: { value: 'mine' } } },
        });
        expect(requireComposerDraftDocument(snapshot.document).composer.text.mutationId).not.toBe(mineBeforeResolution);
        expect(vi.mocked(remote.transport.mutate).mock.calls.at(-1)?.[0]).toMatchObject({ expectedRevision: 2 });
        expect(remote.readCurrent()).toMatchObject({ revision: 3 });
    });

    it('requeues an authoring-field deletion when Keep device resolves its conflict', async () => {
        const cipher = plainCipher();
        const address = { kind: 'newSession', draftId: uuid(205) } as const;
        const storage = createMemoryStorage();
        const seedingRepository = createSessionDraftRepository({
            storage,
            syncEnabled: false,
            cipher,
            randomUUID: () => uuid(206),
            now: () => 1,
        });
        seedingRepository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'keep this', authoring: { directory: 'mine' } },
            materializationIntent: 'userEdit',
        });
        const storageKey = draftRecordKey(canonicalSessionDraftAddressV1(address));
        const replica = JSON.parse(storage.values.get(storageKey)!) as Record<string, unknown>;
        const original = SessionDraftDocumentV1Schema.parse(replica.localRawDocument);
        assertNewSessionDocument(original);
        const baseMutationId = original.target.authoring.directory!.mutationId;
        const remoteDocument = structuredClone(original);
        remoteDocument.target.authoring.directory = { mutationId: uuid(207), value: 'synced' };
        const localDocument = structuredClone(remoteDocument);
        delete localDocument.target.authoring.directory;
        Object.assign(replica, {
            baseRevision: 2,
            baseRawDocument: remoteDocument,
            localRawDocument: localDocument,
            pendingFieldMutations: [{
                path: { kind: 'authoring', fieldId: 'directory' },
                mutationId: uuid(208),
                intent: 'edit',
                baseMutationId,
                field: null,
            }],
            status: 'conflict',
            conflict: {
                fields: [{
                    fieldId: 'target.authoring.directory',
                    path: { kind: 'authoring', fieldId: 'directory' },
                    mine: null,
                    synced: 'synced',
                }],
            },
        });
        storage.set(storageKey, JSON.stringify(replica));
        const remote = createRemote({
            revision: 2,
            content: await cipher.seal(address, remoteDocument),
            createdAt: 1,
            updatedAt: 2,
        }, address);
        const repository = createSessionDraftRepository({
            storage,
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => uuid(209),
            now: () => 3,
        });

        await repository.resolveSessionDraftConflict({
            scope,
            address,
            fieldId: 'target.authoring.directory',
            action: 'keepDevice',
        });

        const snapshot = repository.getSessionDraftSnapshot(scope, address)!;
        expect(snapshot.status).toBe('clean');
        expect(snapshot.document.target.kind).toBe('newSession');
        if (snapshot.document.target.kind !== 'newSession') throw new Error('expected new-session snapshot');
        expect(snapshot.document.target.authoring.directory).toBeUndefined();
        expect(vi.mocked(remote.transport.mutate).mock.calls.at(-1)?.[0]).toMatchObject({ expectedRevision: 2 });
    });

    it.each([true, false])('orders New Session deletion after its save acknowledgement while scope currentness is %s', async (currentAfterSave) => {
        const address = { kind: 'newSession' as const, draftId: uuid(219) };
        const remote = createRemote(undefined, address);
        const saved = createDeferred<void>();
        const acknowledge = createDeferred<void>();
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(), cipher: plainCipher(), syncEnabled: true,
            transport: { ...remote.transport, mutate: async request => {
                const response = await remote.transport.mutate(request);
                if (request.content !== null) { saved.resolve(); await acknowledge.promise; }
                return response;
            } },
        });
        repository.writeNewSessionDraft({ scope, draftId: address.draftId, materializationIntent: 'userEdit', patch: { text: 'Describe this picture' } });
        const flush = repository.flushSessionDraft({ scope, address });
        await saved.promise;
        let current = true;
        const deleting = repository.deleteSessionDraftWithScopedRuntime({ scope, address,
            runtime: { transport: remote.transport, cipher: plainCipher() }, isCurrent: () => current });
        try {
            // The save has committed remotely while its response is in flight.
            // Confirming Delete must share that existing outbox ordering.
            current = currentAfterSave;
            acknowledge.resolve();
            await flush;
            expect(await deleting).toBe(currentAfterSave);
            if (currentAfterSave) {
                expect(remote.readCurrent()?.content).toBeNull();
                expect(repository.getSessionDraftSnapshot(scope, address)).toBeNull();
            } else {
                expect(remote.readCurrent()?.content).not.toBeNull();
                expect(repository.getSessionDraftSnapshot(scope, address)).not.toBeNull();
            }
        } finally { acknowledge.resolve(); }
    });

    it('does not resurrect a remotely deleted draft when a stale offline writer reconnects', async () => {
        const cipher = plainCipher();
        const baseDocument = createSessionDocument('base', uuid(220));
        const remote = createRemote({
            revision: 1,
            content: await cipher.seal(sessionAddress, baseDocument),
            createdAt: 1,
            updatedAt: 1,
        });
        const deletingRepository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => uuid(221),
            now: () => 2,
        });
        const staleRepository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => uuid(222),
            now: () => 3,
        });
        await deletingRepository.materializeExact(scope, sessionAddress);
        await staleRepository.materializeExact(scope, sessionAddress);

        await deletingRepository.deleteSessionDraft({ scope, address: sessionAddress });
        staleRepository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'stale edit' } });
        await staleRepository.flushSessionDraft({ scope, address: sessionAddress });

        expect(remote.readCurrent()).toMatchObject({ revision: 2, content: null });
        expect(staleRepository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'conflict',
            conflict: { fields: [{ fieldId: 'composer.text', mine: 'stale edit', synced: null }] },
        });
    });

    it('protects A -> B -> A submission currentness by mutation token', async () => {
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            syncEnabled: false,
            cipher: plainCipher(),
            randomUUID: (() => {
                const values = [uuid(30), uuid(31), uuid(32), uuid(33), uuid(34), uuid(35), uuid(36), uuid(37), uuid(38)];
                return () => values.shift() ?? uuid(39);
            })(),
            now: () => 5,
        });

        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'A' } });
        const captured = repository.captureSessionDraftCurrentness({ scope, address: sessionAddress });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'B' } });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'A' } });

        await repository.clearSessionDraftCurrentness({ scope, address: sessionAddress, currentness: captured });
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value).toBe('A');
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.mutationId).toBe(uuid(38));
    });

    it('CAS-tombstones a new-session draft when successful launch currentness clears every meaningful field', async () => {
        const cipher = plainCipher();
        const address = { kind: 'newSession', draftId: uuid(240) } as const;
        const remote = createRemote(undefined, address);
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: (() => {
                let next = 241;
                return () => uuid(next++);
            })(),
            now: () => 4,
        });
        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'launch me', authoring: {
                directory: '/workspace/a',
                sessionName: 'Consumed Bot',
                initialSessionFacts: { bot: { kind: 'bot' }, createdAsBot: true },
                promptStack: [{ id: 'session.instructions', enabled: true, required: true, placement: 'system_append',
                    ref: { kind: 'doc', serverId: scope.serverId, artifactId: 'consumed-instructions' } }],
            } },
            materializationIntent: 'userEdit',
        });
        repository.writeSessionDraftLocalSupplement({ scope, address, patch: { newSessionLocalState: {
            selectedSecretId: null,
            instructionsDraft: null,
        } } });
        await repository.flushSessionDraft({ scope, address });
        const currentness = repository.captureSessionDraftCurrentness({ scope, address });

        expect(await repository.clearSessionDraftCurrentness({ scope, address, currentness })).toBe(true);

        expect(repository.getSessionDraftSnapshot(scope, address)).toBeNull();
        expect(repository.listNewSessionDraftProjections(scope)).toEqual([]);
        expect(remote.readCurrent()).toMatchObject({ revision: 1, content: null });
        expect(vi.mocked(remote.transport.mutate).mock.calls.at(-1)?.[0]).toMatchObject({ expectedRevision: 0, content: null });
    });

    it('retains newer local Instructions through accepted launch clearing and an acknowledged draft flush', async () => {
        const address = { kind: 'newSession', draftId: uuid(244) } as const;
        const storage = createMemoryStorage();
        const remote = createRemote(undefined, address);
        const cipher = createSessionDraftCipher({ accountStorage: createSessionDraftAccountStorageFixture('plain'),
            getSessionContext: () => null, randomBytes: length => new Uint8Array(length) });
        const options = { storage, transport: remote.transport, cipher, syncEnabled: true,
            randomUUID: (() => { let next = 600; return () => uuid(next++); })(), now: () => 4 };
        const repository = createSessionDraftRepository(options);
        repository.writeNewSessionDraft({ scope, draftId: address.draftId,
            patch: { text: 'accepted turn', authoring: { directory: '/workspace/a' } },
            materializationIntent: 'userEdit' });
        repository.writeSessionDraftLocalSupplement({ scope, address,
            patch: { newSessionLocalState: { selectedSecretId: null, instructionsDraft: null } } });
        expect(await repository.flushSessionDraft({ scope, address })).toEqual({ status: 'clean' });
        const currentness = repository.captureSessionDraftLaunchCurrentness({ scope, address, userAttemptId: 'accepted-launch' });
        if (!currentness) throw new Error('Expected accepted launch capture');
        const instructionsDraft = { title: 'Next remit', markdown: 'New Instructions authored while Send is pending.' };
        repository.writeSessionDraftLocalSupplement({ scope, address,
            patch: { newSessionLocalState: { selectedSecretId: null, instructionsDraft } } });

        expect(await repository.clearSessionDraftCurrentness({ scope, address, currentness })).toBe(true);
        repository.clearSessionDraftLaunchCurrentness({ scope, address, userAttemptId: 'accepted-launch' });
        expect(await repository.flushSessionDraft({ scope, address })).toEqual({ status: 'clean' });

        const reopened = createSessionDraftRepository(options).getSessionDraftSnapshot(scope, address);
        expect(reopened).toMatchObject({ status: 'clean', materialized: true,
            document: { composer: { text: { value: '' } } },
            localSupplement: { newSessionLocalState: { instructionsDraft } } });
        expect(reopened?.localSupplement.launchCurrentnessCapture).toBeUndefined();
    });

    it('removes a local-only new-session replica when launch currentness clears every meaningful field', async () => {
        const address = { kind: 'newSession', draftId: uuid(245) } as const;
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            syncEnabled: false,
            cipher: plainCipher(),
            randomUUID: () => uuid(246),
            now: () => 4,
        });
        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'launch me' },
            materializationIntent: 'userEdit',
        });
        const currentness = repository.captureSessionDraftCurrentness({ scope, address });

        await repository.clearSessionDraftCurrentness({ scope, address, currentness });

        expect(repository.getSessionDraftSnapshot(scope, address)).toBeNull();
        expect(repository.listNewSessionDraftProjections(scope)).toEqual([]);
    });

    it('preserves a new-session draft when a newer meaningful mutation survives currentness clearing', async () => {
        const address = { kind: 'newSession', draftId: uuid(250) } as const;
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            syncEnabled: false,
            cipher: plainCipher(),
            randomUUID: (() => {
                let next = 251;
                return () => uuid(next++);
            })(),
            now: () => 5,
        });
        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'captured', authoring: { directory: '/workspace/a' } },
            materializationIntent: 'userEdit',
        });
        const currentness = repository.captureSessionDraftCurrentness({ scope, address });
        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'newer edit' },
            materializationIntent: 'userEdit',
        });

        expect(await repository.clearSessionDraftCurrentness({ scope, address, currentness })).toBe(true);

        expect(repository.getSessionDraftSnapshot(scope, address)).toMatchObject({
            materialized: true,
            document: { composer: { text: { value: 'newer edit' } } },
        });
        expect(repository.listNewSessionDraftProjections(scope)).toHaveLength(1);
    });

    it('adopts a newer remote existing-session edit instead of conflicting with a captured clear', async () => {
        const cipher = plainCipher();
        const baseDocument = createSessionDocument('captured', uuid(300));
        const remote = createRemote({
            revision: 1,
            content: await cipher.seal(sessionAddress, baseDocument),
            createdAt: 1,
            updatedAt: 1,
        });
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: (() => {
                let next = 301;
                return () => uuid(next++);
            })(),
            now: () => 3,
        });
        await repository.materializeExact(scope, sessionAddress);
        const currentness = repository.captureSessionDraftCurrentness({
            scope,
            address: sessionAddress,
            fieldIds: ['composer.text'],
        });
        remote.replaceCurrent({
            revision: 2,
            content: await cipher.seal(sessionAddress, createSessionDocument('newer remote', uuid(310))),
            createdAt: 1,
            updatedAt: 2,
        });

        await repository.clearSessionDraftCurrentness({ scope, address: sessionAddress, currentness });

        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'clean',
            conflict: null,
            materialized: true,
            document: { composer: { text: { value: 'newer remote' } } },
        });
        expect(vi.mocked(remote.transport.mutate)).toHaveBeenCalledTimes(1);
    });

    it('keeps a newer remote new-session edit visible when a captured launch clear races it', async () => {
        const cipher = plainCipher();
        const address = { kind: 'newSession', draftId: uuid(320) } as const;
        const remote = createRemote(undefined, address);
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: (() => {
                let next = 321;
                return () => uuid(next++);
            })(),
            now: () => 3,
        });
        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'captured', authoring: { directory: '/workspace/a' } },
            materializationIntent: 'userEdit',
        });
        await repository.flushSessionDraft({ scope, address });
        const currentness = repository.captureSessionDraftCurrentness({ scope, address });
        const newerRemote = structuredClone(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, address)!.document));
        newerRemote.composer.text = { mutationId: uuid(330), value: 'newer remote' };
        remote.replaceCurrent({
            revision: 1,
            content: await cipher.seal(address, newerRemote),
            createdAt: 1,
            updatedAt: 2,
        });

        await repository.clearSessionDraftCurrentness({ scope, address, currentness });

        expect(repository.getSessionDraftSnapshot(scope, address)).toMatchObject({
            status: 'clean',
            conflict: null,
            materialized: true,
            document: { composer: { text: { value: 'newer remote' } } },
        });
        expect(repository.listNewSessionDraftProjections(scope)).toHaveLength(1);
        expect(remote.readCurrent()).toMatchObject({ revision: 2 });
    });

    it('keeps local recovery state when a remote envelope cannot be opened', async () => {
        const remote = createRemote({ revision: 2, content: { t: 'encrypted', c: 'wrong-key' }, createdAt: 1, updatedAt: 2 });
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher: { seal: plainCipher().seal, open: vi.fn(async () => null) },
            randomUUID: () => uuid(40),
            now: () => 3,
        });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'recover me' } });

        await expect(repository.materializeExact(scope, sessionAddress)).rejects.toThrow('Unable to open session draft');

        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'error',
            document: { composer: { text: { value: 'recover me' } } },
        });
    });

    it('sends what was pending when a flush began and leaves edits typed during its write to their writer', async () => {
        const remote = createRemote();
        const held = createDeferred<void>();
        let mutates = 0;
        const retry = vi.fn();
        const repository = createSessionDraftRepository({ storage: createMemoryStorage(), scope, syncEnabled: true,
            cipher: plainCipher(), onFlushRetryRequested: retry,
            transport: { ...remote.transport, mutate: async request => {
                mutates += 1;
                if (mutates === 1) await held.promise;
                return remote.transport.mutate(request);
            } } });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'h' }, materializationIntent: 'userEdit' });
        const first = repository.flushSessionDraft({ scope, address: sessionAddress });
        // Keystrokes while the first write is on the wire: written locally, no flush asked.
        for (const text of ['he', 'hel', 'hell', 'hello']) {
            repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text }, materializationIntent: 'userEdit' });
            await Promise.resolve();
        }
        held.resolve();
        await first;
        await new Promise<void>(resolve => setImmediate(resolve));

        expect({ mutates, retries: retry.mock.calls.length }).toEqual({ mutates: 1, retries: 0 });
        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'pending', document: { composer: { text: { value: 'hello' } } },
        });
        // The writer's own next flush (idle, blur, send, background) sends the latest text once.
        await expect(repository.flushSessionDraft({ scope, address: sessionAddress })).resolves.toEqual({ status: 'clean' });
        expect(mutates).toBe(2);
        expect(remote.readCurrent()?.content).toMatchObject({ t: 'plain', v: { document: { composer: { text: { value: 'hello' } } } } });
    });

    it('still sends an edit whose writer asked for a flush while an earlier write was on the wire', async () => {
        const remote = createRemote();
        const held = createDeferred<void>();
        let mutates = 0;
        const retry = vi.fn();
        const repository = createSessionDraftRepository({ storage: createMemoryStorage(), scope, syncEnabled: true,
            cipher: plainCipher(), onFlushRetryRequested: retry,
            transport: { ...remote.transport, mutate: async request => {
                mutates += 1;
                if (mutates === 1) await held.promise;
                return remote.transport.mutate(request);
            } } });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'first' }, materializationIntent: 'userEdit' });
        const first = repository.flushSessionDraft({ scope, address: sessionAddress });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'cleared on send' }, materializationIntent: 'userEdit' });
        const second = repository.flushSessionDraft({ scope, address: sessionAddress });
        held.resolve();
        await expect(Promise.all([first, second])).resolves.toEqual([{ status: 'clean' }, { status: 'clean' }]);

        expect(mutates).toBe(2);
        expect(retry).not.toHaveBeenCalled();
        expect(remote.readCurrent()?.content).toMatchObject({ t: 'plain', v: { document: { composer: { text: { value: 'cleared on send' } } } } });
    });

    it('still saves an edit whose writer asked for a flush while an earlier flush was storing locally', async () => {
        const remote = createRemote();
        const storing = createDeferred<void>();
        const stored = createDeferred<void>();
        let hold = false;
        const repository = createSessionDraftRepository({ scope, syncEnabled: true, cipher: plainCipher(), transport: remote.transport,
            storage: { ...createMemoryStorage(), flush: async () => { if (hold) { hold = false; storing.resolve(); await stored.promise; } } } });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'sent message' }, materializationIntent: 'userEdit' });
        await repository.flushSessionDraft({ scope, address: sessionAddress });

        hold = true;
        const idle = repository.flushSessionDraft({ scope, address: sessionAddress });
        await storing.promise;
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'cleared on send' }, materializationIntent: 'userEdit' });
        const asked = repository.flushSessionDraft({ scope, address: sessionAddress });
        stored.resolve();
        await expect(Promise.all([idle, asked])).resolves.toEqual([{ status: 'clean' }, { status: 'clean' }]);

        expect(remote.readCurrent()?.content).toMatchObject({ t: 'plain', v: { document: { composer: { text: { value: 'cleared on send' } } } } });
    });

    it('recovers later pending drafts even when the first draft keeps failing', async () => {
        const remote = createRemote();
        const firstAddress = { kind: 'newSession', draftId: uuid(880) } as const;
        const outage = new HappyError('One draft is temporarily unavailable', true, { status: 500, kind: 'server' });
        const repository = createSessionDraftRepository({ storage: createMemoryStorage(), scope,
            transport: { ...remote.transport, mutate: async request => {
                if (request.address.kind === 'newSession') throw outage;
                return remote.transport.mutate(request);
            } }, syncEnabled: true, cipher: plainCipher() });
        repository.writeNewSessionDraft({ scope, draftId: firstAddress.draftId, materializationIntent: 'userEdit', patch: { text: 'blocked draft' } });
        repository.writeExistingSessionDraft({ scope, sessionId: sessionAddress.sessionId, patch: { text: 'recover this independent draft' } });
        await expect(repository.retryPendingSessionDrafts(scope)).rejects.toBe(outage);
        expect(repository.getSessionDraftSnapshot(scope, firstAddress)?.status).toBe('offline');
        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'clean', document: { composer: { text: { value: 'recover this independent draft' } } },
        });
        expect(remote.readCurrent()?.content).toMatchObject({ t: 'plain', v: { document: { composer: { text: { value: 'recover this independent draft' } } } } });
    });

    it('retains a pending Session draft for the next recovery when its encryption context is temporarily unavailable', async () => {
        const remote = createRemote();
        const cipher = plainCipher();
        let available = false;
        const repository = createSessionDraftRepository({ storage: createMemoryStorage(), scope,
            transport: remote.transport, syncEnabled: true, cipher: {
                ...cipher,
                seal: async (address, document) => {
                    if (!available) throw new SessionDraftContextUnavailableError();
                    return cipher.seal(address, document);
                },
            } });
        repository.writeExistingSessionDraft({ scope, sessionId: sessionAddress.sessionId, patch: { text: 'retained edit' } });
        await repository.retryPendingSessionDrafts(scope);
        expect(remote.readCurrent()).toBeNull();
        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)?.status).toBe('offline');
        available = true;
        await repository.retryPendingSessionDrafts(scope);
        expect(remote.readCurrent()?.content).toMatchObject({
            t: 'plain', v: { document: { composer: { text: { value: 'retained edit' } } } },
        });
        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)?.status).toBe('clean');
    });

    it('retains a permanently rejected draft as error rather than offline recovery work', async () => {
        const remote = createRemote();
        const repository = createSessionDraftRepository({ storage: createMemoryStorage(), scope,
            transport: { ...remote.transport, mutate: async () => { throw new HappyError('Rejected draft', false, { status: 400, kind: 'server' }); } },
            syncEnabled: true, cipher: plainCipher() });
        repository.writeExistingSessionDraft({ scope, sessionId: sessionAddress.sessionId, patch: { text: 'keep the rejected edit' } });
        expect(await repository.flushSessionDraft({ scope, address: sessionAddress })).toMatchObject({ status: 'error', failureCause: { phase: 'session_draft.save', httpStatus: 400 } });
        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'error', errorReason: 'transport', document: { composer: { text: { value: 'keep the rejected edit' } } },
        });
        expect(remote.readCurrent()).toBeNull();
    });

    it('classifies a local sealing failure as error without attempting network transport', async () => {
        const transport: SessionDraftRepositoryTransport = {
            read: vi.fn(async () => ({ status: 'absent' as const })),
            list: vi.fn(async () => ({ items: [], nextAfter: undefined })),
            mutate: vi.fn(async () => { throw new Error('network should not run'); }),
        };
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport,
            syncEnabled: true,
            cipher: {
                seal: vi.fn(async () => { throw new Error('local seal failed'); }),
                open: plainCipher().open,
            },
            randomUUID: () => uuid(340),
            now: () => 3,
        });
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'recover me' } });

        expect(await repository.flushSessionDraft({ scope, address: sessionAddress })).toMatchObject({ status: 'error', failureCause: { phase: 'session_draft.seal' } });
        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({ status: 'error', errorReason: 'crypto' });
        expect(transport.mutate).not.toHaveBeenCalled();
    });

    it('adopts equal remote values with newer mutation tokens without creating an empty conflict', async () => {
        const cipher = plainCipher();
        const localDocument = createSessionDocument('same', uuid(60));
        const remote = createRemote({
            revision: 1,
            content: await cipher.seal(sessionAddress, localDocument),
            createdAt: 1,
            updatedAt: 1,
        });
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => uuid(61),
            now: () => 2,
        });
        await repository.materializeExact(scope, sessionAddress);
        const equalRemoteWithNewTokens = createSessionDocument('same', uuid(62));
        remote.replaceCurrent({
            revision: 2,
            content: await cipher.seal(sessionAddress, equalRemoteWithNewTokens),
            createdAt: 1,
            updatedAt: 2,
        });

        await repository.materializeExact(scope, sessionAddress);

        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'clean',
            conflict: null,
            document: { composer: { text: { mutationId: uuid(62), value: 'same' } } },
        });
    });

    it.each(['', '   '] as const)('converges when this device clears text to %j and the synced replica tombstones the draft', async (clearedText) => {
        const cipher = plainCipher();
        const remote = createRemote({
            revision: 1,
            content: await cipher.seal(sessionAddress, createSessionDocument('clear me', uuid(63))),
            createdAt: 1,
            updatedAt: 1,
        });
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => uuid(64),
            now: () => 2,
        });
        await repository.materializeExact(scope, sessionAddress);
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: clearedText } });
        remote.replaceCurrent({ revision: 2, content: null, createdAt: 1, updatedAt: 2 });

        await repository.flushSessionDraft({ scope, address: sessionAddress });

        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toBeNull();
    });

    it('adopts a newer remote edit when the local replica has no pending mutations', async () => {
        const cipher = plainCipher();
        const remote = createRemote({
            revision: 1,
            content: await cipher.seal(sessionAddress, createSessionDocument('first device', uuid(280))),
            createdAt: 1,
            updatedAt: 1,
        });
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => uuid(281),
            now: () => 2,
        });
        await repository.materializeExact(scope, sessionAddress);
        remote.replaceCurrent({
            revision: 2,
            content: await cipher.seal(sessionAddress, createSessionDocument('continued elsewhere', uuid(282))),
            createdAt: 1,
            updatedAt: 2,
        });

        await repository.materializeExact(scope, sessionAddress);

        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'clean',
            conflict: null,
            document: { composer: { text: { value: 'continued elsewhere' } } },
        });
    });

    it('ignores an out-of-order older exact read after adopting a newer revision', async () => {
        const cipher = plainCipher();
        const olderDocument = createSessionDocument('older', uuid(283));
        const newerDocument = createSessionDocument('newer', uuid(284));
        const remote = createRemote({
            revision: 2,
            content: await cipher.seal(sessionAddress, newerDocument),
            createdAt: 1,
            updatedAt: 2,
        });
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => uuid(285),
            now: () => 3,
        });
        await repository.materializeExact(scope, sessionAddress);
        remote.replaceCurrent({
            revision: 1,
            content: await cipher.seal(sessionAddress, olderDocument),
            createdAt: 1,
            updatedAt: 1,
        });

        await repository.materializeExact(scope, sessionAddress);

        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'clean',
            conflict: null,
            document: { composer: { text: { value: 'newer' } } },
        });
    });

    it('does not strand a transient text prefix when the initial new-session create races newer typing', async () => {
        const cipher = plainCipher();
        const address = { kind: 'newSession', draftId: uuid(320) } as const;
        const firstCreateSubmitted = createDeferred<void>();
        const firstCreateReleased = createDeferred<void>();
        let current: Readonly<{
            revision: number;
            content: SessionDraftStoredContentEnvelopeV2 | null;
            createdAt: number;
            updatedAt: number;
        }> | null = null;
        const submittedTexts: string[] = [];
        const transport: SessionDraftRepositoryTransport = {
            read: vi.fn(async () => current === null
                ? { status: 'absent' as const }
                : { status: 'present' as const, record: { address, ...current } }),
            list: vi.fn(async () => ({ items: [], nextAfter: undefined })),
            mutate: vi.fn(async ({ expectedRevision, content }) => {
                expect(expectedRevision).toBe(current?.revision ?? 'absent');
                if (!content || content.t !== 'plain') throw new Error('expected plain new-session draft');
                const text = requireComposerDraftDocument(content.v.document).composer.text.value;
                if (typeof text !== 'string') throw new Error('expected string composer text');
                submittedTexts.push(text);
                current = {
                    revision: current === null ? 0 : current.revision + 1,
                    content,
                    createdAt: current?.createdAt ?? 1,
                    updatedAt: (current?.updatedAt ?? 0) + 1,
                };
                const record = { address, ...current };
                if (submittedTexts.length === 1) {
                    firstCreateSubmitted.resolve();
                    await firstCreateReleased.promise;
                }
                return { status: 'updated' as const, record };
            }),
        };
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport,
            syncEnabled: true,
            cipher,
            randomUUID: (() => {
                let next = 321;
                return () => uuid(next++);
            })(),
            now: () => 3,
        });

        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'co' },
            materializationIntent: 'userEdit',
        });
        const flush = repository.flushSessionDraft({ scope, address });
        await firstCreateSubmitted.promise;
        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'continue' },
            materializationIntent: 'userEdit',
        });
        // The newer edit's writer asks for its flush; it joins the one on the wire.
        void repository.flushSessionDraft({ scope, address });
        firstCreateReleased.resolve();

        expect(await flush).toEqual({ status: 'clean' });
        expect(submittedTexts).toEqual(['co', 'continue']);
        expect(repository.getSessionDraftSnapshot(scope, address)).toMatchObject({
            status: 'clean',
            conflict: null,
            document: { composer: { text: { value: 'continue' } } },
        });
        expect(vi.mocked(transport.mutate).mock.calls.at(-1)?.[0].content).toMatchObject({
            t: 'plain',
            v: { document: { composer: { text: { value: 'continue' } } } },
        });
    });

    it.each(['exact wake', 'snapshot hydration'] as const)('never exposes a conflict when %s observes this device own in-flight save', async (materializationPath) => {
        const cipher = plainCipher();
        let current = {
            revision: 1,
            content: await cipher.seal(sessionAddress, createSessionDocument('base', uuid(286))),
            createdAt: 1,
            updatedAt: 1,
        };
        const firstCommitted = createDeferred<void>();
        const firstMutationReleased = createDeferred<void>();
        let mutationCount = 0;
        const transport: SessionDraftRepositoryTransport = {
            read: vi.fn(async () => ({ status: 'present' as const, record: { address: sessionAddress, ...current } })),
            list: vi.fn(async () => ({ items: [{ address: sessionAddress, ...current }], nextAfter: undefined })),
            mutate: vi.fn(async ({ expectedRevision, content }) => {
                mutationCount += 1;
                expect(expectedRevision).toBe(current.revision);
                current = { ...current, revision: current.revision + 1, content, updatedAt: current.updatedAt + 1 };
                const record = { address: sessionAddress, ...current };
                if (mutationCount === 1) {
                    firstCommitted.resolve();
                    await firstMutationReleased.promise;
                }
                return { status: 'updated' as const, record };
            }),
        };
        const generated = [uuid(287), uuid(288), uuid(289), uuid(290), uuid(291), uuid(292)];
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => generated.shift() ?? uuid(293),
            now: () => 3,
        });
        await repository.materializeExact(scope, sessionAddress);
        const observedStatuses: string[] = [];
        repository.subscribeSessionDraft(scope, sessionAddress, () => {
            const status = repository.getSessionDraftSnapshot(scope, sessionAddress)?.status;
            if (status) observedStatuses.push(status);
        });

        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'co' } });
        const flush = repository.flushSessionDraft({ scope, address: sessionAddress });
        await firstCommitted.promise;
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'continue' } });
        const materialize = materializationPath === 'exact wake'
            ? repository.materializeExact(scope, sessionAddress)
            : repository.ensureSessionDraftRepositoryHydrated(scope);
        await Promise.resolve();
        firstMutationReleased.resolve();
        await Promise.all([flush, materialize]);

        expect(observedStatuses).not.toContain('conflict');
        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'clean',
            conflict: null,
            document: { composer: { text: { value: 'continue' } } },
        });
    });

    it.each([
        { failureBoundary: 'cipher', expectedStatus: 'error' },
        { failureBoundary: 'transport', expectedStatus: 'offline' },
    ] as const)('preserves newer local edits when an in-flight $failureBoundary operation fails', async ({ failureBoundary, expectedStatus }) => {
        const operationStarted = createDeferred<void>();
        const operationReleased = createDeferred<void>();
        const baseCipher = plainCipher();
        const cipher: SessionDraftRepositoryCipher = {
            open: baseCipher.open,
            seal: failureBoundary === 'cipher'
                ? vi.fn(async () => {
                    operationStarted.resolve();
                    await operationReleased.promise;
                    throw new Error('cipher unavailable');
                })
                : baseCipher.seal,
        };
        const transport: SessionDraftRepositoryTransport = {
            read: vi.fn(async () => ({ status: 'absent' as const })),
            list: vi.fn(async () => ({ items: [], nextAfter: undefined })),
            mutate: vi.fn(async () => {
                if (failureBoundary !== 'transport') throw new Error('transport must not run after cipher failure');
                operationStarted.resolve();
                await operationReleased.promise;
                throw new Error('server unavailable');
            }),
        };
        let nextUuid = 350;
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => uuid(nextUuid++),
            now: () => 3,
        });
        const observedTexts: string[] = [];
        repository.subscribeSessionDraft(scope, sessionAddress, () => {
            const text = requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value;
            if (typeof text === 'string') observedTexts.push(text);
        });

        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'h' } });
        const flush = repository.flushSessionDraft({ scope, address: sessionAddress });
        await operationStarted.promise;
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'hello world' } });
        operationReleased.resolve();

        expect(await flush).toMatchObject({ status: expectedStatus });
        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: expectedStatus,
            conflict: null,
            document: { composer: { text: { value: 'hello world' } } },
        });
        expect(observedTexts.at(-1)).toBe('hello world');
    });

    it('rebases a newer pending edit onto its acknowledged field token before a later CAS conflict', async () => {
        const cipher = plainCipher();
        const baseDocument = createSessionDocument('base', uuid(294));
        let mutationCount = 0;
        let firstSubmittedDocument: SessionDraftDocumentV1 | null = null;
        const firstSubmitted = createDeferred<void>();
        const firstMutationReleased = createDeferred<void>();
        const transport: SessionDraftRepositoryTransport = {
            read: vi.fn(async () => ({
                status: 'present' as const,
                record: {
                    address: sessionAddress,
                    revision: 1,
                    content: await cipher.seal(sessionAddress, baseDocument),
                    createdAt: 1,
                    updatedAt: 1,
                },
            })),
            list: vi.fn(async () => ({ items: [], nextAfter: undefined })),
            mutate: vi.fn(async ({ content }) => {
                mutationCount += 1;
                if (mutationCount === 1) {
                    if (!content || content.t !== 'plain') throw new Error('expected plain submitted document');
                    firstSubmittedDocument = structuredClone(content.v.document);
                    firstSubmitted.resolve();
                    await firstMutationReleased.promise;
                    return {
                        status: 'updated' as const,
                        record: { address: sessionAddress, revision: 2, content, createdAt: 1, updatedAt: 2 },
                    };
                }
                if (!firstSubmittedDocument) throw new Error('first submitted document missing');
                const concurrentlyChanged = structuredClone(firstSubmittedDocument) as ExistingSessionDraftDocument;
                concurrentlyChanged.target.routing.recipient = { mutationId: uuid(295), value: { kind: 'user', userId: 'elsewhere' } };
                return {
                    status: 'conflict' as const,
                    current: {
                        address: sessionAddress,
                        revision: 3,
                        content: await cipher.seal(sessionAddress, concurrentlyChanged),
                        createdAt: 1,
                        updatedAt: 3,
                    },
                };
            }),
        };
        const generated = [uuid(296), uuid(297), uuid(298), uuid(299), uuid(300), uuid(301)];
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => generated.shift() ?? uuid(302),
            now: () => 4,
        });
        await repository.materializeExact(scope, sessionAddress);
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'co' } });
        const flush = repository.flushSessionDraft({ scope, address: sessionAddress });
        await firstSubmitted.promise;
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'continue' } });
        void repository.flushSessionDraft({ scope, address: sessionAddress });
        firstMutationReleased.resolve();

        expect(await flush).toEqual({ status: 'pending' });
        const snapshot = repository.getSessionDraftSnapshot(scope, sessionAddress)!;
        expect(snapshot.status).toBe('pending');
        expect(snapshot.conflict).toBeNull();
        expect(requireComposerDraftDocument(snapshot.document).composer.text.value).toBe('continue');
        if (snapshot.document.target.kind !== 'session') throw new Error('expected existing-session snapshot');
        expect(snapshot.document.target.routing.recipient.value).toEqual({ kind: 'user', userId: 'elsewhere' });
    });

    it('rebases a first-prefix CAS conflict from the latest local text typed while the request was in flight', async () => {
        const cipher = plainCipher();
        const firstPrefixSubmitted = createDeferred<void>();
        const firstConflictReleased = createDeferred<void>();
        const submittedTexts: string[] = [];
        let mutationCount = 0;
        const transport: SessionDraftRepositoryTransport = {
            read: vi.fn(async () => ({
                status: 'deleted' as const,
                record: { address: sessionAddress, revision: 1, content: null, createdAt: 1, updatedAt: 1 },
            })),
            list: vi.fn(async () => ({ items: [], nextAfter: undefined })),
            mutate: vi.fn(async ({ expectedRevision, content }) => {
                mutationCount += 1;
                if (!content || content.t !== 'plain') throw new Error('expected plain submitted document');
                submittedTexts.push(requireComposerDraftDocument(content.v.document).composer.text.value as string);
                if (mutationCount === 1) {
                    expect(expectedRevision).toBe('absent');
                    firstPrefixSubmitted.resolve();
                    await firstConflictReleased.promise;
                    return {
                        status: 'conflict' as const,
                        current: { address: sessionAddress, revision: 1, content: null, createdAt: 1, updatedAt: 1 },
                    };
                }
                expect(expectedRevision).toBe(1);
                return {
                    status: 'updated' as const,
                    record: { address: sessionAddress, revision: 2, content, createdAt: 1, updatedAt: 2 },
                };
            }),
        };
        const generated = [uuid(311), uuid(312), uuid(313), uuid(314), uuid(315), uuid(316)];
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => generated.shift() ?? uuid(317),
            now: () => 4,
        });

        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 't' } });
        const flush = repository.flushSessionDraft({ scope, address: sessionAddress });
        await firstPrefixSubmitted.promise;
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'trace-switch' } });
        firstConflictReleased.resolve();

        expect(await flush).toEqual({ status: 'clean' });
        expect(submittedTexts).toEqual(['t', 'trace-switch']);
        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'clean',
            conflict: null,
            document: { composer: { text: { value: 'trace-switch' } } },
        });
    });

    it('preserves text typed while an earlier empty-draft tombstone is in flight', async () => {
        const cipher = plainCipher();
        const baseDocument = createSessionDocument('base', uuid(303));
        const tombstoneSubmitted = createDeferred<void>();
        const tombstoneReleased = createDeferred<void>();
        let revision = 1;
        const transport: SessionDraftRepositoryTransport = {
            read: vi.fn(async () => ({
                status: 'present' as const,
                record: {
                    address: sessionAddress,
                    revision,
                    content: await cipher.seal(sessionAddress, baseDocument),
                    createdAt: 1,
                    updatedAt: 1,
                },
            })),
            list: vi.fn(async () => ({ items: [], nextAfter: undefined })),
            mutate: vi.fn(async ({ content }) => {
                revision += 1;
                if (content === null) {
                    tombstoneSubmitted.resolve();
                    await tombstoneReleased.promise;
                    return {
                        status: 'updated' as const,
                        record: { address: sessionAddress, revision, content: null, createdAt: 1, updatedAt: revision },
                    };
                }
                return {
                    status: 'updated' as const,
                    record: { address: sessionAddress, revision, content, createdAt: 1, updatedAt: revision },
                };
            }),
        };
        const generated = [uuid(304), uuid(305), uuid(306), uuid(307), uuid(308), uuid(309)];
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => generated.shift() ?? uuid(310),
            now: () => 4,
        });
        await repository.materializeExact(scope, sessionAddress);

        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: '' } });
        const flush = repository.flushSessionDraft({ scope, address: sessionAddress });
        await tombstoneSubmitted.promise;
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'hello world' } });
        void repository.flushSessionDraft({ scope, address: sessionAddress });
        tombstoneReleased.resolve();

        expect(await flush).toEqual({ status: 'clean' });
        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'clean',
            document: { composer: { text: { value: 'hello world' } } },
        });
        expect(transport.mutate).toHaveBeenCalledTimes(2);
    });

    it('retains local Instructions authored while accepted launch tombstone acknowledgement is in flight', async () => {
        const address = { kind: 'newSession', draftId: uuid(650) } as const;
        const storage = createMemoryStorage();
        const cipher = createSessionDraftCipher({ accountStorage: createSessionDraftAccountStorageFixture('plain'),
            getSessionContext: () => null, randomBytes: length => new Uint8Array(length) });
        const remote = createRemote(undefined, address);
        const tombstoneSubmitted = createDeferred<void>();
        const tombstoneReleased = createDeferred<void>();
        const transport: SessionDraftRepositoryTransport = { ...remote.transport,
            mutate: vi.fn(async request => {
                if (request.content === null) {
                    tombstoneSubmitted.resolve();
                    await tombstoneReleased.promise;
                }
                return remote.transport.mutate(request);
            }),
        };
        const options = { storage, transport, cipher, syncEnabled: true,
            randomUUID: (() => { let next = 651; return () => uuid(next++); })(), now: () => 4 };
        const repository = createSessionDraftRepository(options);
        repository.writeNewSessionDraft({ scope, draftId: address.draftId, patch: { text: 'accepted turn' },
            materializationIntent: 'userEdit' });
        repository.writeSessionDraftLocalSupplement({ scope, address,
            patch: { newSessionLocalState: { selectedSecretId: null, instructionsDraft: null } } });
        expect(await repository.flushSessionDraft({ scope, address })).toEqual({ status: 'clean' });
        const currentness = repository.captureSessionDraftLaunchCurrentness({ scope, address, userAttemptId: 'accepted-launch' });
        if (!currentness) throw new Error('Expected accepted launch capture');

        const clearing = repository.clearSessionDraftCurrentness({ scope, address, currentness });
        await tombstoneSubmitted.promise;
        const instructionsDraft = { title: 'Next remit', markdown: 'Private authoring after accepted clear began.' };
        const localState = repository.getSessionDraftSnapshot(scope, address)?.localSupplement.newSessionLocalState;
        if (!localState) throw new Error('Expected retained New Session choices');
        repository.writeSessionDraftLocalSupplement({ scope, address,
            patch: { newSessionLocalState: { ...localState,
                instructionsDraft } } });
        tombstoneReleased.resolve();
        expect(await clearing).toBe(true);
        repository.clearSessionDraftLaunchCurrentness({ scope, address, userAttemptId: 'accepted-launch' });
        expect(await repository.flushSessionDraft({ scope, address })).toEqual({ status: 'clean' });

        const reopened = createSessionDraftRepository(options);
        expect(reopened.getSessionDraftSnapshot(scope, address)).toMatchObject({ status: 'clean', materialized: true,
            document: { composer: { text: { value: '' } } },
            localSupplement: { newSessionLocalState: { instructionsDraft } } });
        await reopened.materializeExact(scope, address);
        expect(reopened.getSessionDraftSnapshot(scope, address)?.localSupplement.newSessionLocalState?.instructionsDraft)
            .toEqual(instructionsDraft);
        expect(reopened.listNewSessionDraftProjections(scope)).toHaveLength(1);
        expect(JSON.stringify(remote.readCurrent()?.content)).not.toContain(instructionsDraft.markdown);
    });

    it('reconciles a remotely tombstoned row missing from the active snapshot', async () => {
        const cipher = plainCipher();
        const document = createSessionDocument('delete remotely', uuid(70));
        const remote = createRemote({
            revision: 1,
            content: await cipher.seal(sessionAddress, document),
            createdAt: 1,
            updatedAt: 1,
        });
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => uuid(71),
            now: () => 2,
        });
        await repository.materializeExact(scope, sessionAddress);
        remote.replaceCurrent({ revision: 2, content: null, createdAt: 1, updatedAt: 2 });

        await repository.ensureSessionDraftRepositoryHydrated(scope);

        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toBeNull();
    });

    it('restores a saved Session draft on a held visit after catch-up saw it absent', async () => {
        const cipher = createSessionDraftCipher({
            accountStorage: createSessionDraftAccountStorageFixture('plain'),
            getSessionContext: () => ({ mode: 'plain' }),
            randomBytes: length => new Uint8Array(length),
        });
        const remote = createRemote({
            revision: 1,
            content: await cipher.seal(sessionAddress, createSessionDocument('saved text', uuid(260))),
            createdAt: 1,
            updatedAt: 1,
        });
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(), scope, transport: remote.transport, syncEnabled: true, cipher,
        });
        const visit = () => repository.materializeExact(scope, sessionAddress, undefined, 'held');
        const text = () => repository.getSessionComposerDraftSnapshot(scope, sessionAddress)?.composer.text.value;

        await visit();
        expect(text()).toBe('saved text');
        // A newer draft wake arrives after access was withdrawn. The Home retains the row.
        remote.replaceCurrent({ ...remote.readCurrent()!, revision: 2, updatedAt: 2 });
        vi.mocked(remote.transport.read).mockResolvedValueOnce({ status: 'absent' });
        await Promise.all([repository.materializeExact(scope, sessionAddress, 2), visit()]);
        expect(text()).toBeUndefined();

        await visit();
        expect(text()).toBe('saved text');
        expect(remote.transport.mutate).not.toHaveBeenCalled();

        remote.replaceCurrent({ revision: 3, content: null, createdAt: 1, updatedAt: 3 });
        await repository.materializeExact(scope, sessionAddress, 3);
        await visit();
        expect(text()).toBeUndefined();
    });

    it('saves a pending encrypted Session edit after catch-up saw its retained base as absent', async () => {
        const encryption = new SessionEncryption(sessionAddress.sessionId,
            new SecretBoxEncryption(new Uint8Array(32).fill(7)), new EncryptionCache());
        const admittedContext = { mode: 'e2ee', encryption } as const;
        let context: SessionDraftContext = admittedContext;
        const cipher = createSessionDraftCipher({
            accountStorage: () => null,
            getSessionContext: () => context,
            randomBytes: length => new Uint8Array(length),
        });
        const remote = createRemote({
            revision: 1,
            content: await cipher.seal(sessionAddress, createSessionDocument('saved text', uuid(270))),
            createdAt: 1,
            updatedAt: 1,
        });
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(), scope, transport: remote.transport, syncEnabled: true, cipher,
        });
        const visit = () => repository.materializeExact(scope, sessionAddress, undefined, 'held');
        const snapshot = () => repository.getSessionDraftSnapshot(scope, sessionAddress);

        await visit();
        expect(repository.getSessionComposerDraftSnapshot(scope, sessionAddress)?.composer.text.value).toBe('saved text');
        repository.writeExistingSessionDraft({ scope, sessionId: sessionAddress.sessionId, patch: { text: 'newer offline text' } });

        remote.replaceCurrent({ ...remote.readCurrent()!, revision: 2, updatedAt: 2 });
        context = null;
        vi.mocked(remote.transport.read).mockResolvedValueOnce({ status: 'absent' });
        await Promise.all([repository.materializeExact(scope, sessionAddress, 2), visit()]);
        expect(snapshot()).toMatchObject({
            conflict: null,
            document: { composer: { text: { value: 'newer offline text' } } },
        });
        expect(remote.transport.mutate).not.toHaveBeenCalled();

        context = admittedContext;
        await visit();
        expect(snapshot()).toMatchObject({
            status: 'clean', conflict: null,
            document: { composer: { text: { value: 'newer offline text' } } },
        });
        expect(remote.transport.mutate).toHaveBeenCalledTimes(1);
        const saved = remote.readCurrent()?.content;
        expect(saved?.t).toBe('encrypted');
        if (!saved) throw new Error('Expected the Home to keep the edited draft');
        const document = await cipher.open(sessionAddress, saved);
        expect(requireComposerDraftDocument(document ?? undefined)?.composer.text.value).toBe('newer offline text');
    });

    it.each(['first hydration', 'refresh'] as const)('retains a draft created and edited during %s while applying other-device deletion', async (phase) => {
        const address = { kind: 'newSession', draftId: uuid(290) } as const;
        const remote = createRemote(undefined, address);
        const deletedRemote = createRemote();
        const storage = createMemoryStorage();
        const transport = { ...remote.transport, mutate: (request: Parameters<SessionDraftRepositoryTransport['mutate']>[0]) =>
            (request.address.kind === 'session' ? deletedRemote : remote).transport.mutate(request) };
        const repository = createSessionDraftRepository({ storage, scope, transport,
            syncEnabled: true, cipher: plainCipher() });
        if (phase === 'refresh') await repository.ensureSessionDraftRepositoryHydrated(scope);
        // This previous synced row really disappeared on another device.
        repository.writeExistingSessionDraft({ scope, sessionId: sessionAddress.sessionId, patch: { text: 'previous synced row' } });
        await repository.flushSessionDraft({ scope, address: sessionAddress });
        const listed = createDeferred<void>();
        const release = createDeferred<void>();
        vi.mocked(remote.transport.list).mockImplementation(async () => {
            listed.resolve();
            await release.promise;
            return { items: [], nextAfter: undefined };
        });
        vi.mocked(remote.transport.read).mockResolvedValue({ status: 'absent' });
        const hydration = repository.ensureSessionDraftRepositoryHydrated(scope);
        await listed.promise;
        repository.writeNewSessionDraft({ scope, draftId: address.draftId, patch: { text: 'handoff source' }, materializationIntent: 'userEdit' });
        repository.writeNewSessionDraft({ scope, draftId: address.draftId, patch: { text: 'edit during hydration' }, materializationIntent: 'userEdit' });
        release.resolve();
        await hydration;
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, address)?.document)?.composer.text.value).toBe('edit during hydration');
        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toBeNull();
        const reopened = createSessionDraftRepository({ storage, cipher: plainCipher(), syncEnabled: false });
        expect(requireComposerDraftDocument(reopened.getSessionDraftSnapshot(scope, address)?.document)?.composer.text.value).toBe('edit during hydration');
    });

    it.each(['exact wake', 'first hydration', 'refresh'] as const)('ignores stale absence after a local save completed during %s', async (path) => {
        const address = { kind: 'newSession', draftId: uuid(291) } as const;
        const remote = createRemote(undefined, address);
        const repository = createSessionDraftRepository({ storage: createMemoryStorage(), scope, transport: remote.transport,
            syncEnabled: true, cipher: plainCipher() });
        if (path === 'refresh') await repository.ensureSessionDraftRepositoryHydrated(scope);
        repository.writeNewSessionDraft({ scope, draftId: address.draftId, patch: { text: 'first local text' }, materializationIntent: 'userEdit' });
        const readStarted = createDeferred<void>();
        const release = createDeferred<void>();
        vi.mocked(remote.transport.read).mockImplementationOnce(async () => {
            readStarted.resolve();
            await release.promise;
            return { status: 'absent' };
        });
        const hydration = path === 'exact wake'
            ? repository.materializeExact(scope, address)
            : repository.ensureSessionDraftRepositoryHydrated(scope);
        await readStarted.promise;
        repository.writeNewSessionDraft({ scope, draftId: address.draftId, patch: { text: 'saved during the read' }, materializationIntent: 'userEdit' });
        await repository.flushSessionDraft({ scope, address });
        expect(repository.getSessionDraftSnapshot(scope, address)?.status).toBe('clean');
        release.resolve();
        await hydration;
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, address)?.document)?.composer.text.value).toBe('saved during the read');
        // A subsequent fresh absence must still remove the now-synced draft.
        vi.mocked(remote.transport.read).mockResolvedValue({ status: 'absent' });
        await repository.ensureSessionDraftRepositoryHydrated(scope);
        expect(repository.getSessionDraftSnapshot(scope, address)).toBeNull();
    });

    it.each(['first hydration', 'refresh'] as const)('preserves a save acknowledged while the %s collection request is held', async (phase) => {
        const address = { kind: 'newSession', draftId: uuid(294) } as const;
        const remote = createRemote(undefined, address);
        const repository = createSessionDraftRepository({ storage: createMemoryStorage(), scope, transport: remote.transport,
            syncEnabled: true, cipher: plainCipher() });
        if (phase === 'refresh') {
            repository.writeNewSessionDraft({ scope, draftId: address.draftId, patch: { text: 'previously synced' }, materializationIntent: 'userEdit' });
            await repository.flushSessionDraft({ scope, address });
        }
        const requested = createDeferred<void>();
        const release = createDeferred<void>();
        vi.mocked(remote.transport.list).mockImplementationOnce(async () => {
            requested.resolve();
            await release.promise;
            return { items: [], nextAfter: undefined };
        });
        const hydration = repository.ensureSessionDraftRepositoryHydrated(scope);
        await requested.promise;
        repository.writeNewSessionDraft({ scope, draftId: address.draftId, patch: { text: 'acknowledged after snapshot request' }, materializationIntent: 'userEdit' });
        await repository.flushSessionDraft({ scope, address });
        // The snapshot/exact follow-up still lacks the newly acknowledged row.
        vi.mocked(remote.transport.read).mockResolvedValue({ status: 'absent' });
        release.resolve();
        await hydration;
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, address)?.document)?.composer.text.value).toBe('acknowledged after snapshot request');
        await repository.ensureSessionDraftRepositoryHydrated(scope);
        expect(repository.getSessionDraftSnapshot(scope, address)).toBeNull();
    });

    it('opens listed drafts concurrently and publishes the hydrated snapshot atomically', async () => {
        const baseCipher = plainCipher();
        const otherAddress = { kind: 'session', sessionId: 'session-b' } as const;
        const firstOpen = createDeferred<void>();
        const opened: SessionDraftAddressV2[] = [];
        const cipher: SessionDraftRepositoryCipher = {
            ...baseCipher,
            open: async (address, content) => {
                opened.push(address);
                if (address.kind === 'session' && address.sessionId === sessionAddress.sessionId) await firstOpen.promise;
                return baseCipher.open(address, content);
            },
        };
        const firstDocument = createSessionDocument('first', uuid(230));
        const secondDocument = createSessionDocument('second', uuid(231));
        const transport: SessionDraftRepositoryTransport = {
            list: vi.fn(async () => ({
                items: [
                    { address: sessionAddress, revision: 1, content: await cipher.seal(sessionAddress, firstDocument), createdAt: 1, updatedAt: 1 },
                    { address: otherAddress, revision: 1, content: await cipher.seal(otherAddress, secondDocument), createdAt: 1, updatedAt: 1 },
                ],
                nextAfter: undefined,
            })),
            read: vi.fn(async () => ({ status: 'absent' as const })),
            mutate: vi.fn(async () => { throw new Error('not expected'); }),
        };
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport,
            syncEnabled: true,
            cipher,
            randomUUID: () => uuid(232),
            now: () => 2,
        });
        const observedSnapshots: boolean[] = [];
        const observe = () => {
            observedSnapshots.push(
                repository.getSessionDraftSnapshot(scope, sessionAddress) !== null
                && repository.getSessionDraftSnapshot(scope, otherAddress) !== null,
            );
        };
        repository.subscribeSessionDraft(scope, sessionAddress, observe);
        repository.subscribeSessionDraft(scope, otherAddress, observe);

        const hydration = repository.ensureSessionDraftRepositoryHydrated(scope);
        try {
            await vi.waitFor(() => expect(opened).toEqual([sessionAddress, otherAddress]));
            expect(observedSnapshots).toEqual([]);
        } finally {
            firstOpen.resolve();
            await hydration;
        }

        expect(observedSnapshots).toEqual([true, true]);
        expect(transport.read).not.toHaveBeenCalled();
    });

    it('hydrates openable records while preserving a listed draft whose session context is unavailable', async () => {
        const baseCipher = plainCipher();
        let contextAvailable = false;
        const unavailableAddress = { kind: 'session', sessionId: 'session-b' } as const;
        const laterAddress = { kind: 'newSession', draftId: uuid(235) } as const;
        const firstDocument = createSessionDocument('first', uuid(233));
        const unavailableDocument = createSessionDocument('unavailable', uuid(234));
        const laterDocument = createNewSessionDocument('later', uuid(236));
        const records = await Promise.all([
            { address: sessionAddress, document: firstDocument },
            { address: unavailableAddress, document: unavailableDocument },
            { address: laterAddress, document: laterDocument },
        ].map(async ({ address, document }) => ({
            address,
            revision: 1,
            content: await baseCipher.seal(address, document),
            createdAt: 1,
            updatedAt: 1,
        })));
        const transport: SessionDraftRepositoryTransport = {
            list: vi.fn(async () => ({ items: records, nextAfter: undefined })),
            read: vi.fn(async () => ({ status: 'absent' as const })),
            mutate: vi.fn(async () => { throw new Error('not expected'); }),
        };
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport,
            syncEnabled: true,
            cipher: {
                seal: baseCipher.seal,
                open: vi.fn(async (address, content) => {
                    if (!contextAvailable && address.kind === 'session' && address.sessionId === unavailableAddress.sessionId) {
                        throw new SessionDraftContextUnavailableError();
                    }
                    return baseCipher.open(address, content);
                }),
            },
            randomUUID: () => uuid(237),
            now: () => 2,
        });
        repository.writeExistingSessionDraft({
            scope,
            sessionId: unavailableAddress.sessionId,
            patch: { text: 'preserve locally' },
        });

        expect(await repository.ensureSessionDraftRepositoryHydrated(scope)).toBe(false);

        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document).toEqual(firstDocument);
        expect(repository.getSessionDraftSnapshot(scope, laterAddress)?.document).toEqual(laterDocument);
        expect(repository.listNewSessionDraftProjections(scope).map((draft) => draft.draftId)).toEqual([
            laterAddress.draftId,
        ]);
        expect(repository.getSessionDraftSnapshot(scope, unavailableAddress)).toMatchObject({
            document: { composer: { text: { value: 'preserve locally' } } },
        });
        expect(transport.read).not.toHaveBeenCalled();
        contextAvailable = true;
        expect(await repository.ensureSessionDraftRepositoryHydrated(scope)).toBe(true);
        expect(repository.getSessionDraftSnapshot(scope, unavailableAddress)?.document).toMatchObject({
            composer: { text: { value: 'preserve locally' } },
        });
    });

    it('preserves a locally known draft when exact-read hydration cannot load its session context', async () => {
        const baseCipher = plainCipher();
        const remoteDocument = createSessionDocument('remote', uuid(238));
        const remoteRecord = {
            address: sessionAddress,
            revision: 2,
            content: await baseCipher.seal(sessionAddress, remoteDocument),
            createdAt: 1,
            updatedAt: 2,
        };
        const transport: SessionDraftRepositoryTransport = {
            list: vi.fn(async () => ({ items: [], nextAfter: undefined })),
            read: vi.fn(async () => ({ status: 'present' as const, record: remoteRecord })),
            mutate: vi.fn(),
        };
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport,
            syncEnabled: true,
            cipher: {
                seal: baseCipher.seal,
                open: vi.fn(async () => {
                    throw new SessionDraftContextUnavailableError();
                }),
            },
            randomUUID: () => uuid(239),
            now: () => 3,
        });
        repository.writeExistingSessionDraft({ scope, sessionId: sessionAddress.sessionId, patch: { text: 'local' } });

        await repository.ensureSessionDraftRepositoryHydrated(scope);

        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            document: { composer: { text: { value: 'local' } } },
        });
        expect(transport.read).toHaveBeenCalledWith(sessionAddress);
    });

    it('does not silently classify invalid new-session content as unavailable session context', async () => {
        const address = { kind: 'newSession', draftId: uuid(238) } as const;
        const document = createNewSessionDocument('invalid', uuid(239));
        const cipher = plainCipher();
        const transport: SessionDraftRepositoryTransport = {
            list: vi.fn(async () => ({
                items: [{ address, revision: 1, content: await cipher.seal(address, document), createdAt: 1, updatedAt: 1 }],
                nextAfter: undefined,
            })),
            read: vi.fn(async () => ({ status: 'absent' as const })),
            mutate: vi.fn(async () => { throw new Error('not expected'); }),
        };
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport,
            syncEnabled: true,
            cipher: { seal: cipher.seal, open: vi.fn(async () => null) },
        });

        await expect(repository.ensureSessionDraftRepositoryHydrated(scope))
            .rejects.toThrow(`Unable to open session draft new-session/${address.draftId}`);
        expect(repository.listNewSessionDraftProjections(scope)).toEqual([]);
    });

    it('does not redirect a pending flush through a transport configured for another account', async () => {
        const sealStarted = createDeferred<void>();
        const releaseSeal = createDeferred<void>();
        const baseCipher = plainCipher();
        const firstTransport = createRemote().transport;
        const secondTransport = createRemote().transport;
        const secondScope = { serverId: 'server-a', accountId: 'account-b' } as const;
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            scope,
            transport: firstTransport,
            syncEnabled: true,
            cipher: {
                open: baseCipher.open,
                seal: vi.fn(async (address, document) => {
                    sealStarted.resolve();
                    await releaseSeal.promise;
                    return baseCipher.seal(address, document);
                }),
            },
            randomUUID: () => uuid(240),
            now: () => 2,
        });
        repository.writeExistingSessionDraft({ scope, sessionId: sessionAddress.sessionId, patch: { text: 'account A' } });

        const flush = repository.flushSessionDraft({ scope, address: sessionAddress });
        await sealStarted.promise;
        repository.configure({
            scope: secondScope,
            transport: secondTransport,
            cipher: baseCipher,
            syncEnabled: true,
        });
        releaseSeal.resolve();

        await expect(flush).resolves.toEqual({ status: 'pending' });
        expect(firstTransport.mutate).not.toHaveBeenCalled();
        expect(secondTransport.mutate).not.toHaveBeenCalled();
        expect(repository.getSessionDraftSnapshot(scope, sessionAddress)).toMatchObject({
            status: 'pending',
            document: { composer: { text: { value: 'account A' } } },
        });
    });

    it('does not apply a staged snapshot after the repository is configured for another account', async () => {
        const listStarted = createDeferred<void>();
        const releaseList = createDeferred<void>();
        const address = { kind: 'newSession', draftId: uuid(241) } as const;
        const document = createNewSessionDocument('account A remote', uuid(242));
        const cipher = plainCipher();
        const firstTransport: SessionDraftRepositoryTransport = {
            list: vi.fn(async () => {
                listStarted.resolve();
                await releaseList.promise;
                return {
                    items: [{
                        address,
                        revision: 1,
                        content: await cipher.seal(address, document),
                        createdAt: 1,
                        updatedAt: 1,
                    }],
                    nextAfter: undefined,
                };
            }),
            read: vi.fn(async () => ({ status: 'absent' as const })),
            mutate: vi.fn(async () => { throw new Error('not expected'); }),
        };
        const secondTransport = createRemote().transport;
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            scope,
            transport: firstTransport,
            syncEnabled: true,
            cipher,
        });

        const hydration = repository.ensureSessionDraftRepositoryHydrated(scope);
        await listStarted.promise;
        repository.configure({
            scope: { serverId: 'server-a', accountId: 'account-b' },
            transport: secondTransport,
            syncEnabled: true,
            cipher,
        });
        releaseList.resolve();
        await hydration;

        expect(repository.getSessionDraftSnapshot(scope, address)).toBeNull();
        expect(secondTransport.read).not.toHaveBeenCalled();
        expect(secondTransport.list).not.toHaveBeenCalled();
        expect(secondTransport.mutate).not.toHaveBeenCalled();
    });

    it('keeps an immediate local edit durable when a later snapshot page fails', async () => {
        const storage = createMemoryStorage();
        let resolveFirstPage: ((value: { items: []; nextAfter: string }) => void) | undefined;
        const transport: SessionDraftRepositoryTransport = {
            list: vi.fn()
                .mockImplementationOnce(() => new Promise((resolve) => { resolveFirstPage = resolve; }))
                .mockRejectedValueOnce(new Error('later page failed')),
            read: vi.fn(async () => ({ status: 'absent' as const })),
            mutate: vi.fn(async () => { throw new Error('not expected'); }),
        };
        const repository = createSessionDraftRepository({
            storage,
            transport,
            syncEnabled: true,
            cipher: plainCipher(),
            randomUUID: () => uuid(280),
            now: () => 2,
        });
        const hydration = repository.ensureSessionDraftRepositoryHydrated(scope);

        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'typed while loading' } });
        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value).toBe('typed while loading');
        resolveFirstPage?.({ items: [], nextAfter: 'next' });
        await expect(hydration).rejects.toThrow('later page failed');

        expect(requireComposerDraftDocument(repository.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value).toBe('typed while loading');
        const restored = createSessionDraftRepository({
            storage,
            syncEnabled: false,
            cipher: plainCipher(),
            randomUUID: () => uuid(281),
            now: () => 3,
        });
        expect(requireComposerDraftDocument(restored.getSessionDraftSnapshot(scope, sessionAddress)?.document)?.composer.text.value).toBe('typed while loading');
    });

    it('converts the synced base of a new-session draft, keeps the pending edit and takes the converted base from the Home', async () => {
        const cipher = plainCipher();
        const address = { kind: 'newSession', draftId: uuid(290) } as const;
        const remote = createRemote(undefined, address);
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            transport: remote.transport,
            syncEnabled: true,
            cipher,
            randomUUID: (() => {
                let next = 291;
                return () => uuid(next++);
            })(),
            now: () => 2,
        });
        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'server base' },
            materializationIntent: 'userEdit',
        });
        await repository.flushSessionDraft({ scope, address });
        repository.writeNewSessionDraft({
            scope,
            draftId: address.draftId,
            patch: { text: 'pending local edit' },
            materializationIntent: 'userEdit',
        });
        const serverBase = remote.readCurrent();
        if (!serverBase?.content) throw new Error('Expected the synced draft');
        expect(serverBase.revision).toBe(0);
        const migratedBase = await cipher.open(address, serverBase.content);
        if (!migratedBase) throw new Error('Expected the synced draft content');
        expect(migratedBase).toMatchObject({ composer: { text: { value: 'server base' } } });

        const converted = { revision: 1, content: await cipher.seal(address, migratedBase), createdAt: 1, updatedAt: 3 };
        remote.replaceCurrent(converted);
        vi.mocked(remote.transport.list).mockResolvedValue({ items: [{ address, ...converted }], nextAfter: undefined });
        await repository.ensureSessionDraftRepositoryHydrated(scope);
        await repository.flushSessionDraft({ scope, address });

        // The pending edit went out on top of the converted record.
        const current = remote.readCurrent();
        if (!current?.content) throw new Error('Expected the updated draft');
        expect(current.revision).toBe(2);
        expect(await cipher.open(address, current.content)).toMatchObject({ composer: { text: { value: 'pending local edit' } } });
    });

    it('returns referentially stable snapshots and list projections until the replica changes', () => {
        const repository = createSessionDraftRepository({
            storage: createMemoryStorage(),
            syncEnabled: false,
            cipher: plainCipher(),
            randomUUID: () => uuid(80),
            now: () => 1,
        });
        repository.writeNewSessionDraft({
            scope,
            draftId: '00000000-0000-4000-8000-000000000099',
            patch: { text: 'stable' },
            materializationIntent: 'userEdit',
        });
        const address = { kind: 'newSession', draftId: '00000000-0000-4000-8000-000000000099' } as const;

        expect(repository.getSessionDraftSnapshot(scope, address)).toBe(repository.getSessionDraftSnapshot(scope, address));
        expect(repository.listNewSessionDraftProjections(scope)).toBe(repository.listNewSessionDraftProjections(scope));

        const before = repository.getSessionDraftSnapshot(scope, address);
        repository.writeSessionDraftLocalSupplement({ scope, address, patch: { launchUserAttemptId: 'attempt-1' } });
        expect(repository.getSessionDraftSnapshot(scope, address)).not.toBe(before);
    });

    it('wakes new-session list subscribers only when the new-session list projection can change', async () => {
        let failFlush = false;
        const repository = createSessionDraftRepository({
            storage: { ...createMemoryStorage(), flush: async () => { if (failFlush) throw new Error('disk unavailable'); } },
            syncEnabled: false,
            cipher: plainCipher(),
            randomUUID: () => uuid(90),
            now: () => 1,
        });
        const newAddress = { kind: 'newSession', draftId: uuid(91) } as const;
        repository.writeNewSessionDraft({ scope, draftId: newAddress.draftId, patch: { text: 'new draft' }, materializationIntent: 'userEdit' });
        await new Promise((resolve) => setTimeout(resolve, 0));
        const sessionNotifications: string[] = [];
        repository.subscribeSessionDraft(scope, sessionAddress, () => {
            sessionNotifications.push(repository.getExistingSessionDraftProjection(scope, 'session-a')?.text ?? 'absent');
        });
        let listNotifications = 0;
        repository.subscribeSessionDraftList(scope, () => { listNotifications += 1; });
        const before = repository.listNewSessionDraftProjections(scope);

        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'typing in an existing session' }, materializationIntent: 'userEdit' });
        await expect(repository.deleteSessionDraft({ scope, address: sessionAddress })).resolves.toBe(true);

        expect(sessionNotifications).toEqual(['typing in an existing session', 'absent']);
        expect(listNotifications).toBe(0);
        expect(repository.listNewSessionDraftProjections(scope)).toBe(before);

        repository.writeNewSessionDraft({ scope, draftId: newAddress.draftId, patch: { text: 'edited new draft' }, materializationIntent: 'userEdit' });
        expect(listNotifications).toBe(1);
        expect(repository.listNewSessionDraftProjections(scope)).toMatchObject([
            { draftId: newAddress.draftId, document: { composer: { text: { value: 'edited new draft' } } } },
        ]);

        failFlush = true;
        repository.writeExistingSessionDraft({ scope, sessionId: 'session-a', patch: { text: 'autosave fails' }, materializationIntent: 'userEdit' });
        await vi.waitFor(() => expect(repository.listNewSessionDraftProjections(scope)).toMatchObject([{ status: 'error' }]));
        expect(listNotifications).toBe(2);

        failFlush = false;
        await expect(repository.deleteSessionDraft({ scope, address: newAddress })).resolves.toBe(true);
        expect(repository.listNewSessionDraftProjections(scope)).toEqual([]);
        expect(listNotifications).toBeGreaterThanOrEqual(3);
    });
});

function createSessionDocument(text: string, mutationId: string): ExistingSessionDraftDocument {
    return {
        v: 1 as const,
        composer: {
            text: { mutationId, value: text },
            mentions: { mutationId: uuid(50), value: [] },
            attachments: { mutationId: uuid(51), value: [] },
        },
        target: { kind: 'session' as const, routing: {
            recipient: { mutationId: uuid(52), value: null },
            agentContinuation: { mutationId: uuid(53), value: null },
            executionRunDelivery: { mutationId: uuid(54), value: null },
        } },
        extensions: {},
    };
}

function createNewSessionDocument(text: string, mutationId: string): NewSessionDraftDocument {
    return {
        v: 1 as const,
        composer: {
            text: { mutationId, value: text },
            mentions: { mutationId: uuid(55), value: [] },
            attachments: { mutationId: uuid(56), value: [] },
        },
        target: { kind: 'newSession' as const, authoring: {} },
        extensions: {},
    };
}

function assertNewSessionDocument(document: SessionDraftDocumentV1): asserts document is NewSessionDraftDocument {
    if (document.target.kind !== 'newSession') throw new Error('expected new-session fixture');
}
