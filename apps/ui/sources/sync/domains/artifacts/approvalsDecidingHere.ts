import * as React from 'react';

/** Requests whose first answer this App is still carrying out: running the Action and telling the asking Session. */
type InFlightAnswer = 'approve' | 'reject' | 'cancel' | 'check_consent';
type InFlightDecision = Readonly<{ answer: InFlightAnswer; result: Promise<boolean> }>;

let deciding: ReadonlyMap<string, InFlightDecision> = new Map();
const listeners = new Set<() => void>();

function publish(next: ReadonlyMap<string, InFlightDecision>): void {
    deciding = next;
    for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

/** While it runs, no view of this App reads the request as left behind. */
export async function decideApprovalHere(artifactId: string, answer: InFlightAnswer, decide: () => Promise<boolean>): Promise<boolean> {
    const active = deciding.get(artifactId);
    if (active) {
        return active.answer === 'approve' && answer === 'approve' ? await active.result : await decide();
    }
    const result = Promise.resolve().then(decide);
    publish(new Map(deciding).set(artifactId, { answer, result }));
    try {
        return await result;
    } finally {
        const next = new Map(deciding);
        next.delete(artifactId);
        publish(next);
    }
}

export function useApprovalAnswerInFlight(artifactId: string): InFlightAnswer | undefined {
    const read = () => deciding.get(artifactId)?.answer;
    return React.useSyncExternalStore(subscribe, read, read);
}

export function useApprovalsDecidingHere(): Pick<ReadonlySet<string>, 'has'> {
    return React.useSyncExternalStore(subscribe, () => deciding, () => deciding);
}
