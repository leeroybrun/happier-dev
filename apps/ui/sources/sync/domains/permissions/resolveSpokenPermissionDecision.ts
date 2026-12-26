const permissionTarget = String.raw`(?:it|that|(?:the|this|that) command)`;
const yes = String.raw`(?:yes|yeah|yep|okay|ok)`;
const grant = String.raw`(?:allow|approve)(?: ${permissionTarget})?`;
const refuse = String.raw`(?:deny|decline|reject)(?: ${permissionTarget})?`;
const negatedGrant = String.raw`(?:don't|do not)(?: (?:${grant}|(?:do|run)(?: ${permissionTarget})?))?`;

// Both polarities consume the same request reference grammar. Unrecognized or
// contradictory trailing instructions remain an undecided answer.
const affirmative = new RegExp(String.raw`^(?:${yes}(?: please)?(?: (?:${grant}|go ahead|do it))?|(?:please )?(?:${grant}|go ahead|do it))(?: please)?$`, 'u');
const spokenGrantStart = String.raw`(?:(?:please )?${yes}(?: please)? )?(?:please )?`;
const once = new RegExp(String.raw`^${spokenGrantStart}(?:${grant} )?(?:(?:just )?this )?once(?: please)?$`, 'u');
const session = new RegExp(String.raw`^${spokenGrantStart}(?:${grant} )?for this session(?: please)?$`, 'u');
const persistent = new RegExp(String.raw`^${spokenGrantStart}(?:always(?: ${grant})?|${grant} always)(?: please)?$`, 'u');
// R143 ASR ended an explicit refusal with an unfinished 'I'; complete
// trailing instructions still have to match the refusal grammar.
const negative = new RegExp(String.raw`^(?:(?:no|nope)(?: thanks| thank you| but)?(?: (?:${refuse}|${negatedGrant}))?|(?:please )?(?:${refuse}|${negatedGrant}))(?: please)?(?: i)?$`, 'u');

function normalize(text: string): string {
    return text.trim().toLocaleLowerCase().replace(/[’‘]/gu, "'")
        .replace(/[,.!?。！？]+/gu, ' ').replace(/\s+/gu, ' ').trim();
}

export type SpokenPermissionDecision = 'approved' | 'denied' | 'session' | 'localPersistent'
    | Readonly<{ choiceIds: readonly string[] }>;

/** Interpret a spoken answer; the permission owner still selects an offered option. */
export function resolveSpokenPermissionDecision(
    text: string,
    labels: Readonly<{ yes: string; no: string; choices?: readonly Readonly<{ id: string; label: string }>[] }>,
): SpokenPermissionDecision | null {
    const answer = normalize(text);
    if (!answer) return null;
    if (once.test(answer)
        || answer === normalize(labels.yes) || affirmative.test(answer)) return 'approved';
    if (persistent.test(answer)) return 'localPersistent';
    if (session.test(answer)) return 'session';
    // Preserve the observed unfinished "NO BUT", but never "NO BUT ALLOW IT".
    if (answer === normalize(labels.no) || negative.test(answer)) return 'denied';
    const choiceIds = new Set(labels.choices?.filter(choice => normalize(choice.label) === answer).map(choice => choice.id));
    return choiceIds.size ? { choiceIds: [...choiceIds] } : null;
}
