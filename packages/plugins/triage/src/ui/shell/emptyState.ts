import type { HappierSceneId } from '@happier-dev/plugin-ui';
import { sameTriageSourceIdentity } from '../../corpus/identity/components.js';
import { INTERNAL_TASK_SOURCE_V1 } from '../../internalTasks/identity.js';
import type { TriageLensNarrowingV1 } from '../state/narrowing.js';
import {
    readTriageListFailureNotice,
    type TriageListShellFailureV1,
    type TriageListShellStateV1,
    type TriageTextResolverV1,
} from './windowState.js';

const ENGLISH_TEXT: TriageTextResolverV1 = (_key, fallback = '') => fallback;

/** A lens hiding nothing, for the callers that have no lens to report. */
/**
 * What an empty PRs & Issues list is allowed to say.
 *
 * "Every configured source answered" is a claim about coverage, and the shell
 * used to make it unconditionally — under a partial-coverage banner, and under a
 * banner saying a source had just failed. A reader who is told nothing needs
 * them stops looking, so an empty list that cannot prove completeness must say
 * which kind of empty it is instead.
 *
 * The kinds are exactly the ones the window can actually be in, and they are
 * decided from independent facts the store and the reducer already keep apart:
 * whether a source failed, whether the walk finished, whether the reader's own
 * lens is narrowing the result, and whether anything is configured at all.
 * Precedence runs from the least trustworthy fact to the most: a failure
 * outranks incompleteness and the reader's filter, and incompleteness narrows
 * what a filtered result may claim, because each one falsifies the claim below
 * it.
 *
 * **A narrowed window may not take the healthy treatment at all**
 * (`core/SURFACE.md` §6.2). "Every configured source answered, and none of them
 * has an entry for you" is false while a facet or a query is selected: the
 * sources answered and the reader's own lens removed the rows, and the only
 * honest next action is to adjust that lens rather than to stop looking.
 */
export type TriageListEmptyStateV1 = Readonly<{
    /**
     * `failure` is rendered as an error with a retry; the rest are ordinary
     * empty states, because nothing went wrong in them.
     */
    kind:
        | 'sourceFailure'
        | 'boundedWindow'
        | 'reading'
        | 'noMatch'
        | 'noMatchYet'
        | 'noSearchMatch'
        | 'noSearchMatchYet'
        | 'noTasks'
        | 'noTasksYet'
        | 'taskStart'
        | 'taskFirstRun'
        | 'healthy';
    title: string;
    description: string;
    /** Invocation diagnostics preserved for the failure state's Details disclosure. */
    details?: string;
    /** Ways to undo the narrowing. The Collection renders the window continuation. */
    next: readonly TriageListEmptyNextStepV1[];
}>;

/** One control an empty narrowed list offers; each calls the owner the page already has for it. */
export type TriageListEmptyNextStepV1 = 'clearSearch' | 'clearFilters';

const NO_NEXT_STEPS: readonly TriageListEmptyNextStepV1[] = Object.freeze([]);
const CLEAR_FILTERS_NEXT: readonly TriageListEmptyNextStepV1[] = Object.freeze(['clearFilters'] as const);
const CLEAR_SEARCH_NEXT: readonly TriageListEmptyNextStepV1[] = Object.freeze(['clearSearch'] as const);

const HEALTHY: TriageListEmptyStateV1 = Object.freeze({
    kind: 'healthy',
    title: 'Nothing needs you',
    description: 'Every configured source answered, and none of them has an entry for you right now.',
    next: NO_NEXT_STEPS,
});

const READING: TriageListEmptyStateV1 = Object.freeze({
    kind: 'reading',
    title: 'Still reading your sources',
    description: 'Nothing has come back yet. This list fills in as each source answers.',
    next: NO_NEXT_STEPS,
});

const BOUNDED: TriageListEmptyStateV1 = Object.freeze({
    kind: 'boundedWindow',
    title: 'This list is not complete yet',
    description: 'Some sources had not finished their walk, so entries may still be missing. Refresh to keep reading.',
    next: NO_NEXT_STEPS,
});

const NO_MATCH: TriageListEmptyStateV1 = Object.freeze({
    kind: 'noMatch',
    title: 'Nothing matches these filters',
    description: 'The sources in this view answered, and nothing matches what you selected.',
    next: Object.freeze(['clearFilters'] as const),
});

const NO_MATCH_YET: TriageListEmptyStateV1 = Object.freeze({
    kind: 'noMatchYet',
    title: 'No match yet',
    description: 'Nothing read so far matches these filters, and your sources have more to read.',
    next: CLEAR_FILTERS_NEXT,
});

const NO_SEARCH_MATCH: TriageListEmptyStateV1 = Object.freeze({
    kind: 'noSearchMatch',
    title: 'Nothing matches your search',
    description: 'The sources in this view answered, and nothing matches what you typed.',
    next: Object.freeze(['clearSearch'] as const),
});

const NO_SEARCH_MATCH_YET: TriageListEmptyStateV1 = Object.freeze({
    kind: 'noSearchMatchYet',
    title: 'No search match yet',
    description: 'Nothing read so far matches what you typed, and your sources have more to read.',
    next: CLEAR_SEARCH_NEXT,
});

const NO_TASKS: TriageListEmptyStateV1 = Object.freeze({
    kind: 'noTasks', title: 'No tasks here', description: 'Change the filters or create a task.', next: NO_NEXT_STEPS,
});
const TASK_START: TriageListEmptyStateV1 = Object.freeze({
    kind: 'taskStart', title: 'No tasks yet', description: 'Create a task to get started. You can also bring tasks from a tracker.', next: NO_NEXT_STEPS,
});
/** No task anywhere and no tracker connected: the Tasks first run (`./firstRun.tsx`) is the whole answer. */
const TASK_FIRST_RUN: TriageListEmptyStateV1 = Object.freeze({
    kind: 'taskFirstRun', title: '', description: '', next: NO_NEXT_STEPS,
});
const NO_TASKS_YET: TriageListEmptyStateV1 = Object.freeze({
    kind: 'noTasksYet', title: 'No tasks here', description: 'No tasks read so far are in this lens. More sources may still answer.',
    next: NO_NEXT_STEPS,
});

/**
 * The Daybreak scene of an empty list that settled: nothing for you, or nothing matching the lens.
 * A list still reading, or one that cannot prove it is complete, keeps its text alone.
 */
const EMPTY_SCENES_V1: Readonly<Partial<Record<TriageListEmptyStateV1['kind'], HappierSceneId>>> = Object.freeze({
    healthy: 'inboxZero',
    noMatch: 'noMatch',
    noSearchMatch: 'noMatch',
    noTasks: 'noMatch',
    taskStart: 'inboxZero',
});

export function readTriageListEmptyScene(kind: TriageListEmptyStateV1['kind']): HappierSceneId | undefined {
    return EMPTY_SCENES_V1[kind];
}

const EMPTY_TRANSLATION_KEYS_V1: Readonly<Record<TriageListEmptyStateV1['kind'], Readonly<{
    title: string;
    description: string;
}>>> = Object.freeze({
    sourceFailure: Object.freeze({ title: '', description: '' }),
    healthy: Object.freeze({
        title: 'plugins.triage.surface.empty.healthy.title',
        description: 'plugins.triage.surface.empty.healthy.description',
    }),
    reading: Object.freeze({
        title: 'plugins.triage.surface.empty.reading.title',
        description: 'plugins.triage.surface.empty.reading.description',
    }),
    boundedWindow: Object.freeze({
        title: 'plugins.triage.surface.empty.incomplete.title',
        description: 'plugins.triage.surface.empty.incomplete.description',
    }),
    noMatch: Object.freeze({
        title: 'plugins.triage.surface.empty.noMatch.title',
        description: 'plugins.triage.surface.empty.noMatch.description',
    }),
    noMatchYet: Object.freeze({
        title: 'plugins.triage.surface.empty.noMatchYet.title',
        description: 'plugins.triage.surface.empty.noMatchYet.description',
    }),
    noSearchMatch: Object.freeze({
        title: 'plugins.triage.surface.empty.noSearchMatch.title',
        description: 'plugins.triage.surface.empty.noSearchMatch.description',
    }),
    noSearchMatchYet: Object.freeze({
        title: 'plugins.triage.surface.empty.noSearchMatchYet.title',
        description: 'plugins.triage.surface.empty.noSearchMatchYet.description',
    }),
    noTasks: Object.freeze({ title: 'plugins.triage.tasks.empty.title', description: 'plugins.triage.tasks.empty.description' }),
    noTasksYet: Object.freeze({ title: 'plugins.triage.tasks.empty.title', description: 'plugins.triage.tasks.empty.pending' }),
    taskStart: Object.freeze({ title: 'plugins.triage.tasks.empty.startTitle', description: 'plugins.triage.tasks.empty.startDescription' }),
    // Renders the Tasks first run, whose copy is its own.
    taskFirstRun: Object.freeze({ title: '', description: '' }),
});

/**
 * The catalog keys for one resolved empty state.
 *
 * They live beside the copy rather than in the shell's JSX so the two cannot
 * drift: a fifth kind with no key would otherwise render its English fallback
 * on every locale, and nothing would fail.
 */
/**
 * Every empty slot that carries copy of its own.
 *
 * Derived from the key table rather than listed, so a kind added later cannot go
 * unguarded: TypeScript already forces a new kind into `EMPTY_TRANSLATION_KEYS_V1`,
 * and this derivation carries it into the i18n parity check on its own. A
 * hand-written list could not — a kind missing from EVERY locale would be absent
 * from the list too, and a check comparing locales against each other would call
 * that agreement.
 *
 * `sourceFailure` falls out because it holds no keys: it renders the failure
 * notice's own copy so the two cannot name different connections. That is read
 * from the table rather than excluded by name, so the reason survives a rename.
 */
export const TRANSLATED_TRIAGE_EMPTY_KINDS_V1: readonly TriageListEmptyStateV1['kind'][] =
    Object.freeze((Object.keys(EMPTY_TRANSLATION_KEYS_V1) as TriageListEmptyStateV1['kind'][])
        .filter((kind) => EMPTY_TRANSLATION_KEYS_V1[kind].title !== ''));

export function readTriageListEmptyStateKeys(
    kind: TriageListEmptyStateV1['kind'],
): Readonly<{ title: string; description: string }> {
    return EMPTY_TRANSLATION_KEYS_V1[kind];
}

/**
 * The empty slot of an assembled window.
 *
 * It is only ever reached with zero rows: a retained row is shown beside a
 * failure rather than replaced by it, which is the window owner's decision, not
 * this one's.
 */
export function resolveTriageListEmptyState(input: Readonly<{
    coverage: 'complete' | 'partial';
    /** A retained failure and whose it is. `null` is no failure. */
    failure: TriageListShellFailureV1 | null;
    /** A pass is in flight over this empty window. */
    refreshing: boolean;
    /**
     * Which halves of the reader's own lens are narrowing this window, read
     * from the one narrowing owner (`ui/state/narrowing.ts`).
     *
     * It is required rather than defaulted because an omitted value would claim
     * the healthy state for a filtered result, which is the exact falsehood
     * `core/SURFACE.md` §6.2 forbids. The two causes arrive apart rather than
     * pre-collapsed into one boolean because the sentence differs: a query that
     * matches nothing is cleared from the search box, and a facet that matches
     * nothing is cleared from the rail.
     */
    narrowing: TriageLensNarrowingV1;
    /** The source window has no tasks before the audience join. */
    taskInventoryEmpty?: boolean;
    /** A tracker other than the built-in personal list is connected; without one an empty inventory is a first run. */
    taskTrackerConnected?: boolean;
    /** The reader's locale, for the list of connections a shared failure names. */
    locale?: string;
}>, text: TriageTextResolverV1 = ENGLISH_TEXT): TriageListEmptyStateV1 {
    if (input.failure !== null) {
        // The one failure notice, so the empty slot and the banner beside a
        // non-empty list cannot end up naming different things. It still
        // offers the way out of the reader's own narrowing: the failure is why
        // the answer is unfinished, not a reason to strand the query or filter.
        return Object.freeze({
            kind: 'sourceFailure',
            ...readTriageListFailureNotice(input.failure, text, input.locale),
            next: input.narrowing.facets ? CLEAR_FILTERS_NEXT : input.narrowing.search ? CLEAR_SEARCH_NEXT : NO_NEXT_STEPS,
        });
    }
    if (input.narrowing.facets) {
        // The rail stays visible beside this, so the named next action —
        // adjust or clear a filter — is already on screen. A query narrowing
        // beside a facet still takes this sentence: **Clear filters** is what
        // clears the half the reader cannot see at a glance, and the query is
        // already sitting in the search box above.
        return input.coverage === 'partial' ? NO_MATCH_YET : NO_MATCH;
    }
    if (input.narrowing.search) {
        // The other half of §6.2's four causes. With no facet selected, "adjust
        // or clear a filter" points at a rail with nothing on it, so the
        // sentence names the search box the query is actually in.
        return input.coverage === 'partial' ? NO_SEARCH_MATCH_YET : NO_SEARCH_MATCH;
    }
    if (input.narrowing.tasks) return input.coverage === 'partial' ? NO_TASKS_YET
        : input.taskInventoryEmpty === true ? input.taskTrackerConnected === false ? TASK_FIRST_RUN : TASK_START : NO_TASKS;
    if (input.coverage === 'partial') return input.refreshing ? READING : BOUNDED;
    // A complete window with a refresh in flight is a real, current, empty
    // answer; the pass now running may change it, but nothing said so far is
    // untrue.
    return HEALTHY;
}

/**
 * Whether an empty group in a listed window may say nothing needs the reader: the healthy claim an empty list makes,
 * decided by the same owner from the same facts (a failure, an incomplete read or the reader's own narrowing each
 * falsify it), so the group's quiet line and the whole-list empty state cannot disagree.
 */
export function readTriageQuietGroupClaimV1(
    state: TriageListShellStateV1,
    narrowing: TriageLensNarrowingV1,
): boolean {
    if (state.kind !== 'window') return false;
    return resolveTriageListEmptyState({
        coverage: state.body.coverage,
        failure: state.failure,
        refreshing: state.refreshing,
        narrowing,
    }).kind === 'healthy';
}

/** The empty slot for one resolved shell state, or `null` when rows are shown. */
export function readTriageListEmptyState(
    state: TriageListShellStateV1,
    rowCount: number,
    options: Readonly<{ narrowing: TriageLensNarrowingV1; text?: TriageTextResolverV1; locale?: string }>,
): TriageListEmptyStateV1 | null {
    if (state.kind !== 'window' || rowCount > 0) return null;
    return resolveTriageListEmptyState({
        coverage: state.body.coverage,
        failure: state.failure,
        refreshing: state.refreshing,
        narrowing: options.narrowing,
        taskInventoryEmpty: state.window.rows.length === 0,
        taskTrackerConnected: state.window.lanes.some((lane) => !sameTriageSourceIdentity(lane.source, INTERNAL_TASK_SOURCE_V1)),
        ...(options.locale === undefined ? {} : { locale: options.locale }),
    }, options.text ?? ENGLISH_TEXT);
}

/**
 * The answer drawn BELOW the reader's pins when their narrowing removed every other row. Pins stay visible under a
 * filter (they are the reader's own marks, not a match), so without this a filter ends in pins over a blank canvas.
 * It is the same decision as the whole-list empty state, including the named source failures that prevent a
 * complete answer. The shell places that failure here instead of repeating it above the pins.
 */
export function readTriageListEmptyBelowPinsV1(
    state: TriageListShellStateV1,
    counts: Readonly<{ pinned: number; unpinned: number }>,
    options: Readonly<{ narrowing: TriageLensNarrowingV1; text?: TriageTextResolverV1; locale?: string }>,
): TriageListEmptyStateV1 | null {
    if (state.kind !== 'window' || counts.pinned === 0 || counts.unpinned > 0) return null;
    if (!options.narrowing.facets && !options.narrowing.search) return null;
    return resolveTriageListEmptyState({
        coverage: state.body.coverage,
        failure: state.failure,
        refreshing: state.refreshing,
        narrowing: options.narrowing,
        ...(options.locale === undefined ? {} : { locale: options.locale }),
    }, options.text ?? ENGLISH_TEXT);
}
