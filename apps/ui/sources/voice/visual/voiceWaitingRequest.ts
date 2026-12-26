import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { approvalArtifactBodyMatchesHeaderV1 } from '@happier-dev/protocol/approvals/approvalArtifactHeaderV1';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';

import { waitForDeferredActionResult } from '@/components/approvals/observeActionApprovalContinuation';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { captureLazyActionAccountContext, type LazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { createFrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { isVoiceActionApprovalPending, type VoiceApprovalAsk, type VoiceApprovalGuidance } from '@/sync/ops/actions/voiceActionApprovalAuthority';
import { classifyHomeActionOutcome } from '@/sync/ops/home/homeActionOutcome';
import { subscribeHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { t } from '@/text';
import { fireAndForget } from '@/utils/system/fireAndForget';

export type VoiceWaitingRequest = Readonly<{ artifactId: string; actionId: ActionId; scope: ServerAccountScope;
    /** Whether a spoken yes decides it too, or only the person's tap. */
    guidance: VoiceApprovalGuidance;
    /** The person said yes, here or on another device, and it is on its way: nothing waits for them any more. */
    sending?: true }>;

/** What is asked aloud, and the one sentence that names the request. */
export type SpokenApprovalQuestion = Readonly<{ full: string; /** None when the sentence may not say what happens and where. */ short: string | null }>;

/** Reports the approval an Action asked for. Without a question it takes only a tap. */
export type AskVoiceApproval = (artifactId: string, scope: ServerAccountScope, spokenQuestion?: SpokenApprovalQuestion) => void;

export type VoiceRequestEnd = Readonly<{ actionId: ActionId; input: unknown; result: ActionExecuteResult;
    /** The person said yes and has not stopped the work since, so Voice goes on with what they asked for. */
    continues(): boolean }>;

type VoiceRequest = Readonly<{
    actionId: ActionId;
    input: unknown;
    /** The open tool call. It ends with its answer, so it only matters until then. */
    signal?: AbortSignal;
    /** The person stopped the reply this call belongs to. */
    stopSignal?: AbortSignal;
    /** What the request speaks of, such as the share: once that is gone, nobody can approve it any more. Without one it lives with the call. */
    subject?: AbortSignal;
    /** Draws the request on the Voice card, where it replaces an earlier one with the same key. A step that is drawn with its work has none. */
    cardKey?: string;
    /** The same Action with the same input, asked for again, is the request that still waits. */
    once?: boolean;
    run(asking: Readonly<{ signal: AbortSignal; ask: AskVoiceApproval; isWanted(): boolean; onSending(): void }>): Promise<ActionExecuteResult>;
}>;

export type VoiceWaitingRequests = Readonly<{
    /** What the Voice card draws. */
    read(): readonly VoiceWaitingRequest[];
    subscribe(listener: () => void): () => void;
    /** What Voice was answered when it asked for this request, while that still waits: who decides it and what is asked aloud. */
    readAsked(artifactId: unknown): (ActionExecuteResult & VoiceApprovalAsk) | null;
    /** Voice decided this request itself. How it ended is the answer to that call, so it isn't told again. */
    decided(artifactId: unknown, answer: Promise<ActionExecuteResult>): void;
    /** Takes back one request, or, when the person stops the work, all of them. One that was already approved still ends as it does. Answers whether the one named was taken back. */
    withdraw(artifactId?: string): Promise<ActionExecuteResult | null>;
    /** Runs an Action that may ask the person first. */
    follow(request: VoiceRequest): Promise<ActionExecuteResult & VoiceApprovalAsk>;
}>;

const TAKEN_BACK: ReadonlySet<string> = new Set(['approval_canceled', 'cancelled', 'tool_cancelled']);

/**
 * The requests of one call that wait for the person, for a spoken answer or a tap. An Action that asks answers its tool call at once with
 * the open request, so the person can go on talking; how it ended is told once, when it ended. Every request lives
 * with the call and with what it speaks of.
 */
export function createVoiceWaitingRequests(host: Readonly<{
    signal: AbortSignal;
    /** Bring the Voice card in front of the person. False when they can't see it. */
    present(): boolean;
    tell(end: VoiceRequestEnd): void;
}>): VoiceWaitingRequests {
    const listeners = new Set<() => void>();
    const waiting = new Map<string, Readonly<{
        actionId: ActionId; input: unknown; once: VoiceRequest['once']; answer: ActionExecuteResult & VoiceApprovalAsk;
        withdraw(): Promise<ActionExecuteResult>; decided(answer: Promise<ActionExecuteResult>): void;
    }>>();
    let stops = 0;
    // Not `key`: the card draws an entry by spreading it, and React keeps that name for itself.
    let cards: readonly (VoiceWaitingRequest & Readonly<{ cardKey: string }>)[] = [];
    const draw = (next: typeof cards) => {
        cards = next;
        for (const listener of [...listeners]) listener();
    };
    const work: VoiceWaitingRequests = {
        read: () => cards,
        subscribe(listener) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        readAsked: artifactId => waiting.get(String(artifactId))?.answer ?? null,
        decided(artifactId, answer) { waiting.get(String(artifactId))?.decided(answer); },
        async withdraw(artifactId) {
            if (artifactId !== undefined) return await waiting.get(artifactId)?.withdraw() ?? null;
            stops++;
            for (const { withdraw } of [...waiting.values()]) void withdraw();
            return null;
        },
        follow({ actionId, input, signal, stopSignal, subject, cardKey, once, run }) {
            const open = once && [...waiting].find(([, request]) => request.once && request.actionId === actionId && sameStrictJsonValue(request.input, input));
            if (open) return Promise.resolve(open[1].answer);
            const call = new AbortController();
            const endCall = () => call.abort();
            if (signal?.aborted) endCall();
            else signal?.addEventListener('abort', endCall, { once: true });
            const stopsBefore = stops;
            let answered = false;
            let withdrawn: Promise<ActionExecuteResult> | undefined;
            let decided: Promise<boolean> | undefined;
            /** Ends the request here: off the card, and nothing left that would take it back. */
            let forget = () => {};
            let stopRetrying = () => {};
            const isGone = () => call.signal.aborted || !!stopSignal?.aborted || !!subject?.aborted || host.signal.aborted;
            return new Promise((resolve, reject) => {
                const ask: AskVoiceApproval = (artifactId, scope, spokenQuestion) => {
                    const withdraw = (): Promise<ActionExecuteResult> => withdrawn ??= takeBack();
                    const takeBack = () => {
                        forget();
                        const cancel = async () => {
                            const result = await createFrontDoorActionExecute()('approval.request.decide', { artifactId, decision: 'cancel' }, {
                                surface: 'ui', authority: 'present_user', serverId: scope.serverId, expectedAccountId: scope.accountId,
                            });
                            if (result.ok) stopRetrying();
                            return result;
                        };
                        // A Home that is away, which can be why the call ended, hears it when it is back.
                        stopRetrying = subscribeHomeAccountChange(event => {
                            if (event.source === 'connected') fireAndForget(cancel(), { tag: 'Voice.approval.withdraw' });
                        }, { serverIds: [scope.serverId], reconnect: 'refresh' });
                        return cancel().catch(() => ({ ok: false, errorCode: 'outcome_unknown', error: 'outcome_unknown' }) as const);
                    };
                    const endWith = () => { void withdraw(); };
                    // Nobody waits for it any more: this tool call still hears how it ends.
                    if (isGone()) return endWith();
                    signal?.removeEventListener('abort', endCall);
                    if (cardKey !== undefined) for (const card of cards) if (card.cardKey === cardKey) void waiting.get(card.artifactId)?.withdraw();
                    const guidance = spokenQuestion === undefined ? 'tap_required' : 'spoken_decision';
                    const answer = { ok: true, result: { kind: 'approval_request_created', artifactId, actionId }, voiceApprovalGuidance: guidance,
                        ...(spokenQuestion ? { voiceApprovalQuestion: spokenQuestion.full } : {}) } as const;
                    waiting.set(artifactId, { actionId, input, once, answer, withdraw, decided(result) {
                        // An approval that still runs ends later, and only then is there something to tell.
                        decided = result.then(({ ok, ...decision }) => ok && 'result' in decision
                            && !isVoiceActionApprovalPending(decision.result) && readRecord(decision.result).status !== 'approved', () => false);
                    } });
                    const lives = subject ? [subject, host.signal] : [host.signal];
                    for (const life of lives) life.addEventListener('abort', endWith, { once: true });
                    forget = () => {
                        for (const life of lives) life.removeEventListener('abort', endWith);
                        waiting.delete(artifactId);
                        if (cards.some(card => card.artifactId === artifactId)) draw(cards.filter(card => card.artifactId !== artifactId));
                    };
                    answered = true;
                    resolve(answer);
                    if (cardKey !== undefined) {
                        draw([...cards, { artifactId, actionId, scope, guidance, cardKey }]);
                        host.present();
                    }
                };
                const settle = async (result: ActionExecuteResult) => {
                    if (!answered) return resolve(result);
                    if (host.signal.aborted || (!result.ok && TAKEN_BACK.has(result.errorCode))) return;
                    if (await decided) return;
                    host.tell({ actionId, input, result, continues: () => result.ok && !withdrawn && stops === stopsBefore });
                };
                run({ signal: call.signal, ask, isWanted: () => !withdrawn && !call.signal.aborted,
                    onSending: () => { draw(cards.map(card => card.cardKey === cardKey ? { ...card, sending: true } : card)); } }).finally(() => {
                    signal?.removeEventListener('abort', endCall);
                    stopRetrying();
                    forget();
                }).then(settle, error => answered
                    ? settle({ ok: false, errorCode: 'outcome_unknown', error: 'outcome_unknown' }) : reject(error));
            });
        },
    };
    return work;
}

/** Follows an Action past its own approval to what was done. The Machine that asked also replays it. */
export async function settleAskedAction(input: Readonly<{
    result: ActionExecuteResult;
    actionId: ActionId;
    requestId: string;
    /** The Account that asked, or only its Home: the Account signed in there. */
    scope: ServerAccountScope | Readonly<{ serverId: string; accountId?: undefined }>;
    ask: AskVoiceApproval;
    /** The person's answer is in, wherever it was given. What they approved can still run for a while. */
    onAnswered(): void;
    /** What to ask aloud, when the person's spoken yes is enough for this request. */
    readSpokenQuestion?(artifactId: string, account: LazyActionAccountContext): Promise<SpokenApprovalQuestion>;
}>): Promise<ActionExecuteResult> {
    const { result, readSpokenQuestion } = input;
    const expected = input.scope.accountId === undefined ? undefined : input.scope;
    const outcome = classifyHomeActionOutcome(result);
    if (outcome.kind !== 'approval_pending') return result;
    // Without a signal: a tap can still win from the withdrawal, and what it did must be found.
    const account = await captureLazyActionAccountContext(input.scope.serverId, undefined, undefined, expected);
    const scope = expected ?? account.accountLifetime.scope;
    try {
        input.ask(outcome.artifactId, scope, await readSpokenQuestion?.(outcome.artifactId, account).catch(() => ({ full: t('voiceSurface.approvalDetailsOnScreen'), short: null })));
        return await waitForDeferredActionResult({ result, actionId: input.actionId, requestId: input.requestId,
            lifetime: account.accountLifetime,
            async fetchArtifact(id, reading) {
                const artifact = await account.fetchArtifact(id, { signal: reading, prepareRecipientKeys: false });
                if (typeof artifact?.body === 'string'
                    && approvalArtifactBodyMatchesHeaderV1(artifact.header ?? {}, artifact.body)?.request.status !== 'open') input.onAnswered();
                return artifact;
            },
        });
    } finally {
        account.dispose();
    }
}
