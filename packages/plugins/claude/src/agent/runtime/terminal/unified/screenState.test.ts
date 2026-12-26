import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { scrolledCjkScreenText, scrolledCjkVisibleRows } from './__fixtures__/scrolledCjkComposer.js';

import {
  isClaudeScreenReadyForInput,
  isSafeWindowForModeCycle,
  isSafeWindowForSlashControl,
  parseClaudeScreenState,
  resolveClaudeScreenInFlightSteerVeto,
} from './screenState.js';

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), '__fixtures__');

describe('parseClaudeScreenState — scrolled composer draft', () => {

  it('preserves the visible rows and footer mode of a scrolled CJK draft', () => {
    const state = parseClaudeScreenState(scrolledCjkScreenText);
    expect(state.composerContent).toBe(scrolledCjkVisibleRows.join('\n'));
    expect(state.userDraftPresent).toBe(true);
    expect(state.modeMarker).toBe('bypassPermissions');
  });
  const clipped = [
    '❯ An earlier submitted prompt',
    'Earlier assistant output.',
    '─── ↑ 2 more ───────────────────────────────────────────────────────────────────',
    '  The first visible draft paragraph.',
    '',
    '  The last visible draft paragraph.',
    '────────────────────────────────────────────────────────────────────────────────',
    '  Opus 5.5',
    '  ⏵⏵ auto mode on (shift+tab to cycle)',
  ].join('\n');

  it('reads the bordered viewport instead of an earlier prompt echo and keeps it a user draft', () => {
    const state = parseClaudeScreenState(clipped, { cursor: { x: 35, y: 5 } });
    expect(state.composerContent).toBe('The first visible draft paragraph.\n\nThe last visible draft paragraph.');
    expect(state.composerCursorRelation).toBe('inside_or_after_content');
    expect(state.userDraftPresent).toBe(true);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('user_draft');
  });

  const clippedWithQuotedChoice = clipped.replace(
    '  The last visible draft paragraph.',
    '  ❯ 1. Build the project\n    2. Review the output',
  );

  it('keeps quoted choices inside the scrolled draft without cursor context', () => {
    const state = parseClaudeScreenState(clippedWithQuotedChoice);
    expect(state.composerContent).toContain('❯ 1. Build the project\n2. Review the output');
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(state.inputBoxInteractive).toBe(true);
  });

  it.each([
    ['scrolled', clippedWithQuotedChoice],
    ['unscrolled', [
      '────────────────────',
      '❯ Compare the following:',
      '  ❯ 1. Build the project',
      '    2. Review the output',
      '────────────────────',
    ].join('\n')],
  ])('lets a newer composer win over a quoted choice in an earlier %s frame', (_kind, earlierFrame) => {
    const state = parseClaudeScreenState(`${earlierFrame}\n\n❯ current draft`);
    expect(state.composerContent).toBe('current draft');
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(state.inputBoxInteractive).toBe(true);
  });

  const earlierNumberedFrame = [
    '────────────────────',
    '❯ 1. Compare the following:',
    '  ❯ 1. Build the project',
    '    2. Review the output',
    '────────────────────',
  ].join('\n');

  it.each([
    ['scrolled', clippedWithQuotedChoice],
    ['numbered', earlierNumberedFrame],
  ])('keeps quoted choices in both an earlier %s frame and the current framed draft', (_kind, earlierFrame) => {
    const state = parseClaudeScreenState([
      earlierFrame,
      '',
      '────────────────────',
      '❯ Draft with a different example:',
      '  ❯ 1. Read the notes',
      '    2. Summarize them',
      '────────────────────',
    ].join('\n'));
    expect(state.composerContent).toContain('❯ 1. Read the notes');
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(state.inputBoxInteractive).toBe(true);
  });

  it.each([
    ['scrolled', clippedWithQuotedChoice],
    ['numbered', earlierNumberedFrame],
  ])('blocks input on a real chooser below the %s draft', (_kind, earlierFrame) => {
    const state = parseClaudeScreenState([
      earlierFrame,
      '',
      'Reset cache?',
      '❯ 1. Yes, reset it',
      '  2. No, go back',
      'Enter to confirm · Esc to cancel',
    ].join('\n'));
    expect(state.unrecognizedConfirmationDialogVisible).toBe(true);
    expect(state.inputBoxInteractive).toBe(false);
  });

  it('requires the complete bordered shape and lets a newer normal composer win', () => {
    expect(parseClaudeScreenState(clipped.replace('────────────────────────────────────────────────────────────────────────────────\n', '')).composerContent)
      .toBe('An earlier submitted prompt');
    expect(parseClaudeScreenState(`${clipped}\n❯ current draft`).composerContent).toBe('current draft');
    const withoutStatus = clipped.split('\n').slice(0, -2).join('\n');
    expect(parseClaudeScreenState(`${withoutStatus}\n❯ current draft`).composerContent).toBe('current draft');
    expect(parseClaudeScreenState('  A transcript paragraph\n────────────────\n  ⏵⏵ auto mode on').composerContent).toBeNull();
  });

  it('preserves shell ownership when its scrolled viewport has the native shell footer', () => {
    const state = parseClaudeScreenState(clipped.replace('  Opus 5.5\n  ⏵⏵ auto mode on (shift+tab to cycle)', '  ! for shell mode'));
    expect(state.composerContent).toBeNull();
    expect(state.shellComposerContent).toBe('The first visible draft paragraph.\n\nThe last visible draft paragraph.');
    expect(isClaudeScreenReadyForInput(state)).toBe(false);
  });
});

const CLAUDE_2_1_228_USAGE_LIMIT_DIALOG = [
  "You've hit your session limit · resets 2:40am (Europe/Zurich)",
  '',
  'What do you want to do?',
  '❯ 1. Stop and wait for limit to reset',
  '  2. Switch to usage credits',
  '  3. Switch to Team plan',
  '',
  'Enter to confirm · Esc to cancel',
].join('\n');

const CROPPED_SINGLE_OPTION_USAGE_LIMIT_DIALOG = [
  'What do you want to do?',
  '❯ 1. Stop and wait for limit to reset',
].join('\n');

// Native 2.1.316 chooser labels: installed executable bytes 318821800–318823900 and
// 318831900–318833700; viewport shape from incident-weekly-limit-after-numbered-transcript.txt.
const CLAUDE_2_1_316_CROPPED_USAGE_LIMIT_DIALOG = readFileSync(
  new URL('./__fixtures__/claude-2.1.316-cropped-usage-limit.txt', import.meta.url),
  'utf8',
);

describe('parseClaudeScreenState — usage-limit chooser', () => {
  it.each([
    [1, 'Stop and wait for limit to reset', 'at Nov 8, 4pm'],
    [2, 'Stop and wait for limit to reset', 'shortly'],
    [3, 'Stop and wait for limit to reset', 'when the limit resets'],
    [1, 'Stop', 'when the limit resets'],
    [2, 'Stop', 'at Nov 8, 4pm'],
    [3, 'Stop', 'shortly'],
  ] as const)('recognizes the cropped 2.1.316 chooser focused on %i with %s / %s', (focus, stop, automatic) => {
    const capture = CLAUDE_2_1_316_CROPPED_USAGE_LIMIT_DIALOG
      .replace('Stop and wait for limit to reset', stop)
      .replace('at Nov 8, 4pm', automatic)
      .replace('❯ 1.', '  1.')
      .replace(`  ${focus}.`, `❯ ${focus}.`);
    const state = parseClaudeScreenState(capture);

    expect(state.usageLimitDialogVisible).toBe(true);
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(state.visibleDialogSelection?.options.map((option) => option.focused)).toEqual(
      [1, 2, 3].map((choice) => choice === focus),
    );
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('usage_limit_dialog');
  });

  it('recognizes usage-limit semantics independently of option index', () => {
    const state = parseClaudeScreenState([
      'What do you want to do?',
      '',
      '  1. Switch to usage credits',
      '❯ 2. Stop and wait for limit to reset',
      '',
      'Enter to confirm · Esc to cancel',
    ].join('\n'));

    expect(state.usageLimitDialogVisible).toBe(true);
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
  });

  it.each([
    ['skipped option number', CLAUDE_2_1_316_CROPPED_USAGE_LIMIT_DIALOG.replace('  2.', '  4.')],
    ['duplicate focus', CLAUDE_2_1_316_CROPPED_USAGE_LIMIT_DIALOG.replace('  2.', '❯ 2.')],
    ['missing focus', CLAUDE_2_1_316_CROPPED_USAGE_LIMIT_DIALOG.replace('❯ 1.', '  1.')],
    ['historical semantics', [
      'What do you want to do?',
      'Stop and wait for limit to reset',
      '',
      'What do you want to do?',
      '',
      '❯ 1. Continue the build',
      '  2. Cancel the build',
    ].join('\n')],
  ])('keeps usage recognition fail-closed for %s', (_name, capture) => {
    const state = parseClaudeScreenState(capture);

    expect(state.usageLimitDialogVisible).toBe(false);
    if (_name !== 'missing focus') expect(state.unrecognizedConfirmationDialogVisible).toBe(true);
  });

});

function ready(screen: string): boolean {
  return isClaudeScreenReadyForInput(parseClaudeScreenState(screen));
}

describe('parseClaudeScreenState — mode footer evidence', () => {
  it('keeps a clipped permission footer unknown rather than inferring default or a historical mode', () => {
    const screen = ['⏵⏵ auto mode on', '────────────────────', '❯ ', '────────────────────', '  Opus 5.5'].join('\n');
    expect(parseClaudeScreenState(screen).modeMarker).toBeNull();
  });

  it.each([
    ['⏸ manual', 'default'],
    ['⏸ plan', 'plan'],
    ['⏵⏵ accept edits', 'acceptEdits'],
    ['⏵⏵ auto', 'auto'],
    ['⏵⏵ bypass permissions', 'bypassPermissions'],
  ] as const)('recognizes the compact Claude footer %s', (footer, mode) => {
    const screen = ['────────────────────', '❯ ', '────────────────────', `  ${footer} · 1 background`].join('\n');
    expect(parseClaudeScreenState(screen).modeMarker).toBe(mode);
  });
});

describe('parseClaudeScreenState readiness', () => {
  it('recognizes an active usage-limit wait footer without treating historical notices as current', () => {
    const footer = [
      '  ⚠ Usage limit reached · limit resets 5:10pm · clau.de/wrap-up',
      '    Continuing automatically at 5:10pm · esc to cancel',
      '  Opus 5.5',
      '  ⏵⏵ bypass permissions on (shift+tab to cycle)',
    ];
    const composer = ['────────────────────', '❯ sounds good, proceed and contniue', '────────────────────'];
    const active = parseClaudeScreenState([...composer, ...footer].join('\n'));

    expect(active.usageLimitWaitVisible).toBe(true);
    expect(active.usageLimitDialogVisible).toBe(false);
    expect(active.generating).toBe(false);
    expect(isSafeWindowForSlashControl(active)).toBe(false);
    expect(resolveClaudeScreenInFlightSteerVeto(active)).toBe('usage_limit_wait');

    const empty = parseClaudeScreenState(['────────────────────', '❯ ', '────────────────────', ...footer].join('\n'));
    expect(empty.usageLimitWaitVisible).toBe(true);
    expect(empty.inputBoxInteractive).toBe(true);
    expect(isClaudeScreenReadyForInput(empty)).toBe(true);
    expect(resolveClaudeScreenInFlightSteerVeto(empty)).toBeNull();

    const historical = parseClaudeScreenState([...footer, ...composer].join('\n'));
    expect(historical.usageLimitWaitVisible).toBe(false);
    expect(historical.inputBoxInteractive).toBe(true);
  });

  it('treats the sparse Rewind message selector as terminal input ownership, never a composer', () => {
    const state = parseClaudeScreenState([
      '   Rewind',
      '',
      '   Restore the code and/or conversation to the point before…',
      '',
      '     ↑ 4 more above',
      '     previous user message',
      '     2 files changed +53 -4',
      '',
      '   ❯ (current)',
      '',
      '',
      '   Enter to continue · Esc to cancel',
    ].join('\n'));

    expect(state.selectionListVisible).toBe(true);
    expect(state.composerContent).toBeNull();
    expect(state.userDraftPresent).toBe(false);
    expect(isClaudeScreenReadyForInput(state)).toBe(false);
    expect(isSafeWindowForSlashControl(state)).toBe(false);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('selection_list');
  });

  it.each([
    ['weekly limit', CLAUDE_2_1_228_USAGE_LIMIT_DIALOG.replace('session limit', 'weekly limit')],
    ['trust', ['Do you trust the files in this folder?', '❯ 1. Yes, proceed', '  2. No, exit'].join('\n')],
    ['model switch', ['Switch model?', 'Reading from cache may produce different results.', '', '❯ 1. Yes, switch', '  2. No, go back'].join('\n')],
    ['generic', ['Choose an action', '', '❯ 1. Continue', '  2. Cancel', '', 'Enter to confirm · Esc to cancel'].join('\n')],
  ])('keeps the active %s choices and focus independent of numbered transcript history', (_name, dialog) => {
    const focused = dialog.replace('❯ 1.', '  1.').replace('  2.', '❯ 2.');
    const expected = parseClaudeScreenState(focused);
    const state = parseClaudeScreenState([
      'Earlier response:', '  1. First historical point', '  2. Second historical point', '', focused,
    ].join('\n'));
    expect(state.visibleNumberedDialog?.options).toEqual(expected.visibleNumberedDialog?.options);
    expect(state.visibleDialogSelection).toEqual(expected.visibleDialogSelection);
    expect(state.visibleDialogSelection?.options.map((option) => option.focused)).toEqual(
      expected.visibleNumberedDialog!.options.map((_option, index) => index === 1),
    );
    if (_name === 'weekly limit') expect(state.usageLimitDialogVisible).toBe(true);
  });

  it('recognizes the current usage-limit chooser without pinning its paid alternatives', () => {
    const state = parseClaudeScreenState(CLAUDE_2_1_228_USAGE_LIMIT_DIALOG);

    expect(state.usageLimitDialogVisible).toBe(true);
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('usage_limit_dialog');

    const changedAlternatives = parseClaudeScreenState(
      CLAUDE_2_1_228_USAGE_LIMIT_DIALOG
        .replace('Switch to usage credits', 'Use another billing source')
        .replace('Switch to Team plan', 'Choose an organization plan'),
    );
    expect(changedAlternatives.usageLimitDialogVisible).toBe(true);

    const changedWaitLabel = parseClaudeScreenState(
      CLAUDE_2_1_228_USAGE_LIMIT_DIALOG.replace(
        'Stop and wait for limit to reset',
        'Wait until your session limit resets',
      ),
    );
    expect(changedWaitLabel.usageLimitDialogVisible).toBe(true);

    const changedHeading = parseClaudeScreenState(
      CLAUDE_2_1_228_USAGE_LIMIT_DIALOG.replace(
        "You've hit your session limit",
        'You have reached your usage limit',
      ),
    );
    expect(changedHeading.usageLimitDialogVisible).toBe(true);
  });

  it('recognizes a cropped usage-limit chooser when only its first option remains visible', () => {
    const state = parseClaudeScreenState(CROPPED_SINGLE_OPTION_USAGE_LIMIT_DIALOG);

    expect(state.usageLimitDialogVisible).toBe(true);
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('usage_limit_dialog');
  });

  it('does not mistake an unrelated numbered chooser for a usage-limit dialog', () => {
    const state = parseClaudeScreenState([
      'What do you want to do?',
      '> 1. Stop and wait for the build to finish',
      '  2. Cancel the build',
    ].join('\n'));

    expect(state.usageLimitDialogVisible).toBe(false);
    expect(state.unrecognizedConfirmationDialogVisible).toBe(true);
  });

  it('recognizes the provenance-pinned Claude 2.1.205 Fable safeguard chooser', () => {
    const capture = readFileSync(join(fixturesDir, 'claude-2.1.205-safeguard-pause.ansi'), 'utf8');
    const state = parseClaudeScreenState(capture);

    expect(state.safeguardPauseDialogVisible).toBe(true);
    expect(state.safeguardPauseDialogOptions).toEqual([
      { choice: 'switch_model', label: 'Switch to Opus 4.8', modelLabel: 'Opus 4.8' },
      { choice: 'edit_prompt_and_retry', label: 'Edit prompt and retry with Fable 5', modelLabel: 'Fable 5' },
    ]);
  });
  it('recognizes the boxed composer the real TUI renders', () => {
    const screen = [
      '╭──────────────────────────────╮',
      '│ >                            │',
      '╰──────────────────────────────╯',
    ].join('\n');
    expect(ready(screen)).toBe(true);
  });

  it('recognizes the ❯ composer glyph (U+276F)', () => {
    expect(ready('❯ ')).toBe(true);
  });

  it('does not treat a ❯-marked dialog menu selection line as a composer', () => {
    const screen = [
      'Switch model?',
      '❯ 1. Yes',
      '  2. No',
    ].join('\n');
    expect(ready(screen)).toBe(false);
  });

  it('exposes the composer draft content for own-leftover matching (lane X1)', () => {
    const state = parseClaudeScreenState('│ > my pending draft │');
    expect(state.userDraftPresent).toBe(true);
    expect(state.composerContent).toBe('my pending draft');

    const empty = parseClaudeScreenState('│ > │');
    expect(empty.composerContent).toBe('');
    expect(parseClaudeScreenState('no composer here').composerContent).toBeNull();
  });

  it('does not infer readiness from the fresh-session prompt without a captured composer', () => {
    expect(ready('What would you like to work on?')).toBe(false);
  });

  it('does not infer readiness from a mode footer without a captured composer', () => {
    expect(ready('accept edits on (shift+tab to cycle)')).toBe(false);
  });

  it('stays not-ready while generating', () => {
    expect(ready('✻ Pondering… (esc to interrupt)\n│ > │')).toBe(false);
  });

  it('stays not-ready while the permissions editor tab row is visible', () => {
    const screen = 'Permissions  Recently denied  Allow  Ask  Deny  Workspace\n│ > │';
    expect(ready(screen)).toBe(false);
  });

  it('stays not-ready for trust-folder and permission dialogs', () => {
    expect(ready('Do you trust the files in this folder?\n❯ 1. Yes, proceed')).toBe(false);
    expect(ready('Bash command…\nDo you want to proceed?\n❯ 1. Yes')).toBe(false);
  });

  it('stays not-ready while the slash command picker is open', () => {
    const screen = [
      '│ > /mod │',
      '  /model Switch the current model',
    ].join('\n');
    expect(ready(screen)).toBe(false);
  });

  it('stays not-ready while the user holds a draft in the composer', () => {
    expect(ready('│ > draft text the user typed │')).toBe(false);
  });

  it('stays not-ready on heavy-resume non-interactive screens', () => {
    const screen = [
      'Loading conversation...',
      'Rendering resumed transcript history',
      'Running 6 Explore agents...',
    ].join('\n');
    expect(ready(screen)).toBe(false);
  });

  it('recognizes Claude heavy-session resume choice as a known blocking dialog', () => {
    const screen = [
      'This session is 18h 2m old and 560.4k tokens.',
      '',
      '❯ 1. Resume from summary',
      '  2. Resume full session',
    ].join('\n');
    const state = parseClaudeScreenState(screen);

    expect(state.resumeChoiceDialogVisible).toBe(true);
    expect(state.resumeChoiceDialogOptions).toEqual(['resume_from_summary', 'resume_full_session']);
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(isClaudeScreenReadyForInput(state)).toBe(false);
    expect(isSafeWindowForSlashControl(state)).toBe(false);
    expect(isSafeWindowForModeCycle(state)).toBe(false);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('resume_choice_dialog');
  });

  it('recognizes the same resume choice when the terminal renders an ASCII focus marker', () => {
    const state = parseClaudeScreenState([
      'This session is 18h 2m old and 560.4k tokens.',
      '',
      '> 1. Resume from summary',
      '  2. Resume full session',
    ].join('\n'));

    expect(state.resumeChoiceDialogVisible).toBe(true);
    expect(state.resumeChoiceDialogOptions).toEqual(['resume_from_summary', 'resume_full_session']);
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
  });

  it('recognizes the Fable safeguard pause chooser as a known blocking dialog', () => {
    const screen = [
      'Session paused',
      '',
      "Fable 5's safeguards flagged this message.",
      '',
      '❯ 1. Switch to Opus 4.8',
      '  2. Edit prompt and retry with Fable 5',
    ].join('\n');
    const state = parseClaudeScreenState(screen);

    expect(state.safeguardPauseDialogVisible).toBe(true);
    expect(state.safeguardPauseDialogOptions).toEqual([
      { choice: 'switch_model', label: 'Switch to Opus 4.8', modelLabel: 'Opus 4.8' },
      { choice: 'edit_prompt_and_retry', label: 'Edit prompt and retry with Fable 5', modelLabel: 'Fable 5' },
    ]);
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(isClaudeScreenReadyForInput(state)).toBe(false);
    expect(isSafeWindowForSlashControl(state)).toBe(false);
    expect(isSafeWindowForModeCycle(state)).toBe(false);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('safeguard_pause_dialog');
  });

  it('recognizes the captured Claude usage-limit dialog as provider unavailable, not a composer draft', () => {
    const incident = readFileSync(join(fixturesDir, 'incident-89861-ratelimit-resume.ansi'), 'utf8');
    const state = parseClaudeScreenState(incident);

    expect(state).toMatchObject({
      composerContent: '/rate-limit-options',
      userDraftPresent: false,
      usageLimitDialogVisible: true,
      unrecognizedConfirmationDialogVisible: false,
      inputBoxInteractive: false,
    });
    expect(isClaudeScreenReadyForInput(state)).toBe(false);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('usage_limit_dialog');
  });

  it('keeps a captured healthy idle composer writable', () => {
    const healthy = readFileSync(join(fixturesDir, 'healthy-92862-idle.ansi'), 'utf8');
    const state = parseClaudeScreenState(healthy);

    expect(state).toMatchObject({
      composerContent: '',
      userDraftPresent: false,
      inputBoxInteractive: true,
    });
    expect(isClaudeScreenReadyForInput(state)).toBe(true);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBeNull();
  });

  it('does not infer readiness from a mode footer while the composer is absent', () => {
    const state = parseClaudeScreenState([
      'Applied runtime control; transcript is redrawing',
      '  ⏵⏵ accept edits on (shift+tab to cycle)',
    ].join('\n'));

    expect(state.composerContent).toBeNull();
    expect(state.inputBoxInteractive).toBe(true);
    expect(isClaudeScreenReadyForInput(state)).toBe(false);
    expect(isSafeWindowForSlashControl(state)).toBe(false);
    expect(isSafeWindowForModeCycle(state)).toBe(false);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('no_interactive_composer');
  });

  it('preserves unproven resume-prefill text for controller-owned residue matching', () => {
    const state = parseClaudeScreenState('❯ Continue where you left off');

    expect(state.composerContent).toBe('Continue where you left off');
    expect(state.userDraftPresent).toBe(true);
    expect(isClaudeScreenReadyForInput(state)).toBe(false);
  });

  it('keeps similar unknown numbered startup dialogs fail-closed', () => {
    const screen = [
      'This session is 18h 2m old and 560.4k tokens.',
      '',
      '❯ 1. Delete history',
      '  2. Continue anyway',
    ].join('\n');
    const state = parseClaudeScreenState(screen);

    expect(state.resumeChoiceDialogVisible).toBe(false);
    expect(state.resumeChoiceDialogOptions).toEqual([]);
    expect(state.unrecognizedConfirmationDialogVisible).toBe(true);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('unrecognized_confirmation_dialog');
  });
});

describe('parseClaudeScreenState control echoes', () => {
  it('parses a [1m] model confirmation echo, with and without "and saved"', () => {
    expect(parseClaudeScreenState('Set model to claude-sonnet-4-6[1m]').visibleModel)
      .toBe('claude-sonnet-4-6[1m]');
    expect(parseClaudeScreenState('Set model to claude-sonnet-4-6[1m] and saved').visibleModel)
      .toBe('claude-sonnet-4-6[1m]');
  });

  it('parses the real 2.1.170 effort confirmation wording including ultracode', () => {
    expect(parseClaudeScreenState('Set effort level to xhigh').visibleEffort).toBe('xhigh');
    expect(parseClaudeScreenState('Set effort level to ultracode').visibleEffort).toBe('ultracode');
  });
});

describe('resolveClaudeScreenInFlightSteerVeto', () => {
  // Live capture 2026-06-11 (remote-dev incident cmq8y3nlx): the real spinner can omit
  // "esc to interrupt" (`\u273d Billowing\u2026 (10m 24s \u00b7 \u2193 20.4k tokens)`).
  it('detects generation from a real spinner line WITHOUT the esc-to-interrupt suffix', () => {
    const liveCapture = [
      '\u273d Billowing\u2026 (10m 24s \u00b7 \u2193 20.4k tokens)',
      '\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500',
      '\u276f ',
      '\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500',
    ].join('\n');
    expect(parseClaudeScreenState(liveCapture).generating).toBe(true);
  });

  it('does not mistake a completion line (no parens) for generation', () => {
    expect(parseClaudeScreenState('\u2733 Crunched for 6s\n\u276f ').generating).toBe(false);
  });

  it('reads the interrupt hint as an item of the footer, and not from a sentence of Claude', () => {
    const rule = '─'.repeat(60);
    const screen = (answer: string, footer: string) => parseClaudeScreenState(
      ['❯ tell me a story', '', answer, '', rule, '❯ ', rule, footer].join('\n'), { cursor: { x: 2, y: 5 } });
    const idle = '⏵⏵ auto mode on (shift+tab to cycle) · ← for agents';
    // Footer of Claude Code 2.1.325 in the first seconds of a turn, before the status row shows its time.
    expect(screen('✢ Considering…', '⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt · ← for agents').generating).toBe(true);
    expect(screen('⏺ Press esc to interrupt the build.', idle).generating).toBe(false);
  });

  // D19b: an idle interactive composer is a SAFE steer surface — typed text submits as the next
  // message, exactly like typing in the attached TUI.
  it('is safe on an idle interactive composer (D19b)', () => {
    const idle = '\u256d\u2500\u2500\u2500\u256e\n\u2502 > \u2502\n\u2570\u2500\u2500\u2500\u256f\n  ? for shortcuts';
    expect(resolveClaudeScreenInFlightSteerVeto(parseClaudeScreenState(idle))).toBeNull();
  });

  it('is safe while provably generating with a clean composer', () => {
    const state = parseClaudeScreenState('✻ Pondering… (esc to interrupt)\n│ > │');
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBeNull();
  });

  it('treats the queued-message banner as proof Claude is queueing typed input', () => {
    const state = parseClaudeScreenState('Press up to edit queued messages\n│ > │');
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBeNull();
  });

  it.each([
    ['permission_prompt', 'Do you want to proceed?\n❯ 1. Yes'],
    ['trust_prompt', 'Do you trust the files in this folder?'],
    ['switch_model_dialog', 'Switch model?\n❯ 1. Yes'],
    ['permission_editor', 'Permissions  Recently denied  Allow  Ask  Deny  Workspace'],
    ['user_draft', '✻ Pondering… (esc to interrupt)\n│ > user draft │'],
    ['no_interactive_composer', 'transcript only, no composer at all'],
  ])('vetoes %s screens (fail-closed)', (reason, screen) => {
    expect(resolveClaudeScreenInFlightSteerVeto(parseClaudeScreenState(screen))).toBe(reason);
  });

  it('vetoes the slash picker mid-generation', () => {
    const screen = [
      '✻ Pondering… (esc to interrupt)',
      '│ > /mod │',
      '  /model Switch the current model',
    ].join('\n');
    expect(resolveClaudeScreenInFlightSteerVeto(parseClaudeScreenState(screen))).toBe('slash_picker');
  });
});

// Live probe capture 2026-06-11 (Claude Code 2.1.173, tmux): `/effort high` on a conversation
// cached at a different effort opens a confirmation dialog instead of applying.
const CLAUDE_2_1_173 = {
  effortChangeDialog: [
    '❯ /effort low',
    '  ⎿  Set effort level to low (saved as your default for new sessions): Quick, straightforward implementation',
    '     with minimal overhead',
    '',
    '▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔',
    '   Change effort level?',
    '   Your next response will be slower and use more tokens',
    '',
    '   This conversation is cached for the current effort level. Switching to high means the full history gets',
    '   re-read on your next message.',
    '',
    '   ❯ 1. Yes, switch to high',
    '     2. No, go back',
  ].join('\n'),
  effortKept: [
    '❯ /effort low',
    '  ⎿  Set effort level to low (saved as your default for new sessions): Quick, straightforward implementation',
    '     with minimal overhead',
    '',
    '❯ /effort high',
    '  ⎿  Kept effort level as low',
    '──────────────────────────────',
    '❯ ',
    '──────────────────────────────',
  ].join('\n'),
  effortSetAfterStaleSet: [
    '❯ /effort low',
    '  ⎿  Set effort level to low (saved as your default for new sessions): Quick, straightforward implementation',
    '     with minimal overhead',
    '',
    '❯ /effort high',
    '  ⎿  Set effort level to high (saved as your default for new sessions): Comprehensive implementation with',
    '     extensive testing and documentation',
    '──────────────────────────────',
    '❯ ',
    '──────────────────────────────',
  ].join('\n'),
} as const;

describe('parseClaudeScreenState — effort change confirmation dialog (incident cmq8y3nlx, L6)', () => {
  it('detects the Change effort level? dialog with its target level and blocks the safe window', () => {
    const state = parseClaudeScreenState(CLAUDE_2_1_173.effortChangeDialog);
    expect(state.effortChangeDialogVisible).toBe(true);
    expect(state.effortChangeDialogTarget).toBe('high');
    expect(state.inputBoxInteractive).toBe(false);
    expect(isSafeWindowForSlashControl(state)).toBe(false);
    expect(isSafeWindowForModeCycle(state)).toBe(false);
    expect(isClaudeScreenReadyForInput(state)).toBe(false);
  });

  it('does not flag the dialog on a screen that merely echoes kept/set confirmation rows', () => {
    const state = parseClaudeScreenState(CLAUDE_2_1_173.effortKept);
    expect(state.effortChangeDialogVisible).toBe(false);
    expect(state.inputBoxInteractive).toBe(true);
    expect(isSafeWindowForSlashControl(state)).toBe(true);
  });

  it('reports the latest effort confirmation as kept when the dialog was declined', () => {
    const state = parseClaudeScreenState(CLAUDE_2_1_173.effortKept);
    expect(state.latestEffortConfirmation).toEqual({ kind: 'kept', level: 'low' });
    expect(state.keptEffortNoticeCount).toBe(1);
  });

  it('prefers the LATEST set-confirmation when older ones linger in scrollback', () => {
    const state = parseClaudeScreenState(CLAUDE_2_1_173.effortSetAfterStaleSet);
    expect(state.latestEffortConfirmation).toEqual({ kind: 'set', level: 'high' });
    expect(state.visibleEffort).toBe('high');
  });

  it('does not mistake a transcript prompt echo above an empty composer for a user draft', () => {
    // Live capture 2026-06-11: executed prompts echo as `❯ reply OK again` rows in the transcript;
    // the REAL composer is the last composer line at the bottom of the screen.
    const state = parseClaudeScreenState([
      '❯ reply OK again',
      '',
      '⏺ OK. Ready when you are.',
      '──────────────────────────────',
      '❯ ',
      '──────────────────────────────',
    ].join('\n'));
    expect(state.userDraftPresent).toBe(false);
    expect(state.inputBoxInteractive).toBe(true);
    expect(isSafeWindowForSlashControl(state)).toBe(true);
  });

  it('vetoes in-flight steering while the effort dialog is visible (typed text would answer it)', () => {
    expect(resolveClaudeScreenInFlightSteerVeto(parseClaudeScreenState(CLAUDE_2_1_173.effortChangeDialog)))
      .toBe('effort_change_dialog');
  });
});

const CLAUDE_2_1_174_FRESH_PLACEHOLDER = [
  ' ⚠ 1 setup issue: statusline · /doctor',
  '',
  ' ▎ Fable 5 is here! Our newest model for',
  ' ▎ complex, long-running work.',
  '',
  '────────────────────────────────────────────────',
  '❯ Try "refactor <filepath>"',
  '────────────────────────────────────────────────',
  '',
  '  ← for agents',
].join('\n');

describe('parseClaudeScreenState — effort default nudge (Claude Code 2.1.274, footer-less chooser)', () => {
  // Live capture (0.2 session cmu5bmmtf01lxtmqa2v77al95): Claude's startup "Use <model> at <to>
  // effort by default?" nudge renders an unindexed ❯ chooser with NO "Enter to confirm · Esc to
  // cancel" footer. Reading the focused row as a composer draft left startup readiness waiting
  // forever while no dialog was ever published to the user.
  const nudge = readFileSync(join(fixturesDir, 'claude-2.1.274-effort-default-nudge.ansi'), 'utf8');

  it('recognizes the nudge as the effort-change dialog with a focused selection and no composer draft', () => {
    const state = parseClaudeScreenState(nudge, { cursor: { x: 3, y: 21 } });
    expect(state.effortChangeDialogVisible).toBe(true);
    expect(state.effortChangeDialogTarget).toBe('high');
    expect(state.visibleDialogSelection).toEqual({
      kind: 'focused',
      options: [
        { label: 'Keep xhigh', focused: true },
        { label: 'Switch Fable 5.1 to high effort', focused: false },
      ],
    });
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(state.userDraftPresent).toBe(false);
    expect(state.inputBoxInteractive).toBe(false);
    expect(isClaudeScreenReadyForInput(state)).toBe(false);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('effort_change_dialog');
  });

  it('captures a footer-less unindexed chooser with unknown wording as a generic dialog', () => {
    const state = parseClaudeScreenState([
      '────────────────────────────────────────',
      ' Share anonymous usage data?',
      '',
      '   Helps improve Claude Code. You can change this any time with /config.',
      '',
      '   ❯ Not now',
      '     Yes, share usage data',
      '',
    ].join('\n'));
    expect(state.unrecognizedConfirmationDialogVisible).toBe(true);
    expect(state.unrecognizedConfirmationDialog).toMatchObject({
      context: ['Share anonymous usage data?', 'Helps improve Claude Code. You can change this any time with /config.'],
      options: [
        { choice: 'option_1', label: 'Not now' },
        { choice: 'option_2', label: 'Yes, share usage data' },
      ],
    });
    expect(state.userDraftPresent).toBe(false);
    expect(isClaudeScreenReadyForInput(state)).toBe(false);
  });

  it('still reads a rule-boxed multi-line draft as the composer, not a chooser', () => {
    const state = parseClaudeScreenState([
      '⏺ Done.',
      '',
      '────────────────────────────────────────',
      '❯ first line of my draft',
      '  second line of my draft',
      '────────────────────────────────────────',
      '  ⏵⏵ accept edits on (shift+tab to cycle)',
    ].join('\n'), { cursor: { x: 25, y: 4 } });
    expect(state.visibleDialogSelection).toBeNull();
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(state.userDraftPresent).toBe(true);
    expect(state.composerContent).toBe('first line of my draft\nsecond line of my draft');
  });

  it.each(['', 'Start', '1. Start'])('keeps a quoted numbered row inside the framed draft starting with %s', (firstLine) => {
    const screen = [
      '────────────────────',
      `❯ ${firstLine}`,
      '  ─── Build check ───',
      '  ❯ 2. review the output',
      '────────────────────',
    ].join('\n');

    expect(parseClaudeScreenState(screen)).toMatchObject({
      composerContent: `${firstLine}\n─── Build check ───\n❯ 2. review the output`,
      inputBoxInteractive: true,
      userDraftPresent: true,
      unrecognizedConfirmationDialogVisible: false,
    });
  });

  it('keeps a titled rule inside a draft between the opening and closing rules', () => {
    const screen = [
      '────── Work session ──────────',
      '❯ 1. check the build',
      '  ─── Build check ───',
      '  then review the output',
      '────────────────────',
    ].join('\n');

    expect(parseClaudeScreenState(screen)).toMatchObject({
      composerContent: '1. check the build\n─── Build check ───\nthen review the output',
      inputBoxInteractive: true,
    });
  });

  it('keeps a numbered draft interactive when the terminal host only supplies the screen text', () => {
    const state = parseClaudeScreenState([
      '────────────────────',
      '❯ 1. check the build',
      '  2. review the output',
      '────────────────────',
    ].join('\n'));

    expect(state.composerContent).toBe('1. check the build\n2. review the output');
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(state.visibleDialogSelection).toBeNull();
    expect(state.inputBoxInteractive).toBe(true);
  });

  it('does not mistake an echoed multi-line prompt above an empty composer for a chooser', () => {
    const state = parseClaudeScreenState([
      '❯ please summarize the change',
      '  and list the touched files',
      '',
      '⏺ Summary: two files changed.',
      '',
      '────────────────────────────────────────',
      '❯',
      '────────────────────────────────────────',
      '  ⏵⏵ accept edits on (shift+tab to cycle)',
    ].join('\n'), { cursor: { x: 2, y: 6 } });
    expect(state.visibleDialogSelection).toBeNull();
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(state.composerContent).toBe('');
    expect(isClaudeScreenReadyForInput(state)).toBe(true);
  });
});

describe('parseClaudeScreenState — empty-composer placeholder hint (2.1.174 fresh session)', () => {
  it('keeps the Try "<hint>" text fail-closed as a draft without style or cursor evidence', () => {
    const state = parseClaudeScreenState(CLAUDE_2_1_174_FRESH_PLACEHOLDER);
    expect(state.composerContent).toBe('Try "refactor <filepath>"');
    expect(state.userDraftPresent).toBe(true);
  });

  it('treats the Try "<hint>" placeholder as an EMPTY composer when cursor proves the input is empty', () => {
    const state = parseClaudeScreenState(CLAUDE_2_1_174_FRESH_PLACEHOLDER, {
      cursor: { x: 2, y: 6 },
    });
    expect(state.composerContent).toBe('');
    expect(state.userDraftPresent).toBe(false);
    expect(isClaudeScreenReadyForInput(state)).toBe(true);
    expect(isSafeWindowForSlashControl(state)).toBe(true);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBeNull();
  });

  it('treats a segmented dim placeholder as an EMPTY composer even when spaces reset styling', () => {
    const segmentedDim = CLAUDE_2_1_174_FRESH_PLACEHOLDER.replace(
      '❯ Try "refactor <filepath>"',
      '❯ \x1b[2mstart\x1b[0m \x1b[2mthe\x1b[0m \x1b[2mdev\x1b[0m \x1b[2mserver\x1b[0m \x1b[2mso\x1b[0m \x1b[2mI\x1b[0m \x1b[2mcan\x1b[0m \x1b[2msee\x1b[0m \x1b[2mit\x1b[0m',
    );
    const state = parseClaudeScreenState(segmentedDim, { cursor: { x: 2, y: 6 } });
    expect(state.composerContent).toBe('');
    expect(state.userDraftPresent).toBe(false);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBeNull();
  });

  it('still treats REAL typed text starting with Try but not quote-wrapped as a draft', () => {
    const typed = CLAUDE_2_1_174_FRESH_PLACEHOLDER.replace(
      '❯ Try "refactor <filepath>"',
      '❯ Try harder on the parser fix',
    );
    expect(parseClaudeScreenState(typed).userDraftPresent).toBe(true);
  });

  it('treats the typographic-quote placeholder variant as empty when cursor proves it', () => {
    const curly = CLAUDE_2_1_174_FRESH_PLACEHOLDER.replace(
      '❯ Try "refactor <filepath>"',
      '❯ Try “fix typecheck errors”',
    );
    const state = parseClaudeScreenState(curly, { cursor: { x: 2, y: 6 } });
    expect(state.userDraftPresent).toBe(false);
    expect(state.composerContent).toBe('');
  });
});

describe('parseClaudeScreenState — unrecognized confirmation dialogs (P-B fail-closed)', () => {
  it('recognizes Claude 2.1.259 hidden-shortcut trust choices as a dialog, not a composer draft', () => {
    const state = parseClaudeScreenState([
      'Quick safety check: is this a project you created or one you trust?',
      '',
      '❯ No, exit',
      '  Yes, I trust this folder',
      '',
      'Enter to confirm · Esc to cancel',
    ].join('\n'));

    expect(state.trustFolderPromptVisible).toBe(true);
    expect(state.userDraftPresent).toBe(false);
    expect(state.visibleDialogSelection).toEqual({
      kind: 'focused',
      options: [
        { label: 'No, exit', focused: true },
        { label: 'Yes, I trust this folder', focused: false },
      ],
    });
  });

  it.each([
    ['switch model', [
      'Switch model?', '', '❯ No, go back', '  Yes, switch', '', 'Enter to confirm · Esc to cancel',
    ], 'switchModelDialogVisible'],
    ['effort change', [
      'Change effort level?',
      'Switching to high means the full history gets re-read before Claude can continue.',
      '', '❯ No, go back', '  Yes, switch to high', '', 'Enter to confirm · Esc to cancel',
    ], 'effortChangeDialogVisible'],
    ['resume choice', [
      'This session is 18h old and 560.4k tokens.', '',
      '❯ Resume from summary (recommended)', '  Resume full session as-is', '  Don’t ask me again',
      '', 'Enter to confirm · Esc to cancel',
    ], 'resumeChoiceDialogVisible'],
    ['safeguard pause', [
      'Session paused', 'Fable 5\'s safeguards flagged this message.', '',
      '❯ Switch to Opus 4.8', '  Edit prompt and retry with Fable 5', '', 'Enter to confirm · Esc to cancel',
    ], 'safeguardPauseDialogVisible'],
    ['usage limit', [
      "You've hit your session limit · resets 2:40am (Europe/Zurich)", 'What do you want to do?', '',
      '❯ Stop and wait for limit to reset', '  Switch to usage credits', '', 'Enter to confirm · Esc to cancel',
    ], 'usageLimitDialogVisible'],
  ] as const)('recognizes a hidden-shortcut %s chooser from semantics and presentation', (_name, lines, key) => {
    const state = parseClaudeScreenState(lines.join('\n'));

    expect(state[key]).toBe(true);
    expect(state.visibleDialogSelection?.kind).toBe('focused');
    expect(state.userDraftPresent).toBe(false);
  });

  it('captures an unknown hidden-shortcut dialog as a generic choice', () => {
    const state = parseClaudeScreenState([
      'Choose a newly introduced behavior',
      '',
      '❯ Do the new thing',
      '  Cancel',
      '',
      'Enter to confirm · Esc to cancel',
    ].join('\n'));

    expect(state.unrecognizedConfirmationDialogVisible).toBe(true);
    expect(state.unrecognizedConfirmationDialog?.options).toEqual([
      { choice: 'option_1', label: 'Do the new thing' },
      { choice: 'option_2', label: 'Cancel' },
    ]);
    expect(state.userDraftPresent).toBe(false);
  });

  it('captures the live external-imports confirmation as a generic dialog', () => {
    const state = parseClaudeScreenState([
      'Allow external CLAUDE.md file imports?',
      '',
      'This project imports instructions from outside the current working directory.',
      '',
      '❯ No, disable external imports',
      '  Yes, allow external imports',
      '',
      'Enter to confirm · Esc to cancel',
    ].join('\n'));

    expect(state.unrecognizedConfirmationDialog).toMatchObject({
      context: ['Allow external CLAUDE.md file imports?', 'This project imports instructions from outside the current working directory.'],
      options: [
        { choice: 'option_1', label: 'No, disable external imports' },
        { choice: 'option_2', label: 'Yes, allow external imports' },
      ],
    });
    expect(state.userDraftPresent).toBe(false);
  });

  // Shape mirrors the live 2.1.170/2.1.173 selection dialogs (`Switch model?` / `Change effort
  // level?`): a `❯`-marked numbered option list. An UNRECOGNIZED heading must fail closed —
  // typing or Escape could answer/decline it (incident cmq8y3nlx class).
  const unrecognizedDialog = [
    ' Reset conversation cache?',
    ' Your next response may be slower',
    '',
    ' ❯ 1. Yes, reset it',
    '   2. No, go back',
  ].join('\n');

  it('detects an unrecognized ❯-numbered confirmation dialog and blocks every safe window', () => {
    const state = parseClaudeScreenState(unrecognizedDialog, { cursor: { x: 3, y: 3 } });
    expect(state.unrecognizedConfirmationDialogVisible).toBe(true);
    expect(state.inputBoxInteractive).toBe(false);
    expect(isSafeWindowForSlashControl(state)).toBe(false);
    expect(isSafeWindowForModeCycle(state)).toBe(false);
    expect(isClaudeScreenReadyForInput(state)).toBe(false);
  });

  it('detects an ASCII-focused numbered dialog without treating it as a composer', () => {
    const state = parseClaudeScreenState([
      'WARNING: Claude Code running in Bypass Permissions mode',
      'By proceeding, you accept all responsibility for actions taken while this mode is enabled.',
      '',
      '> 1. No, exit',
      '  2. Yes, I accept',
      'Enter to confirm � Esc to cancel',
    ].join('\n'), { cursor: { x: 0, y: 3 } });

    expect(state.unrecognizedConfirmationDialogVisible).toBe(true);
    expect(state.unrecognizedConfirmationDialog?.options).toEqual([
      { choice: '1', label: 'No, exit' },
      { choice: '2', label: 'Yes, I accept' },
    ]);
    expect(state.composerContent).toBeNull();
    expect(isClaudeScreenReadyForInput(state)).toBe(false);
  });

  it('blocks the safe window even when a footer mode marker is visible (marker must not imply a composer)', () => {
    const state = parseClaudeScreenState([unrecognizedDialog, '', '  ⏵⏵ accept edits on'].join('\n'));
    expect(state.unrecognizedConfirmationDialogVisible).toBe(true);
    expect(state.inputBoxInteractive).toBe(false);
    expect(isSafeWindowForSlashControl(state)).toBe(false);
  });

  it('does not flag RECOGNIZED dialogs (switch model / effort change / permission / trust)', () => {
    expect(parseClaudeScreenState('Switch model?\n❯ 1. Yes, switch\n  2. No, go back').unrecognizedConfirmationDialogVisible).toBe(false);
    expect(parseClaudeScreenState(CLAUDE_2_1_173.effortChangeDialog).unrecognizedConfirmationDialogVisible).toBe(false);
    expect(parseClaudeScreenState('Do you want to proceed?\n❯ 1. Yes').unrecognizedConfirmationDialogVisible).toBe(false);
    expect(parseClaudeScreenState('Do you trust the files in this folder?\n❯ 1. Yes, proceed').unrecognizedConfirmationDialogVisible).toBe(false);
  });

  it('does not flag an idle composer or a plain transcript echo screen', () => {
    expect(parseClaudeScreenState('│ > │').unrecognizedConfirmationDialogVisible).toBe(false);
    expect(parseClaudeScreenState([
      '❯ reply OK again',
      '──────────────────────────────',
      '❯ ',
      '──────────────────────────────',
    ].join('\n')).unrecognizedConfirmationDialogVisible).toBe(false);
  });

  it('lets direct cursor ownership of an empty composer override a selection-shaped transcript artifact', () => {
    const screen = [
      'Assistant response:',
      '❯ 2. Payment: cash only',
      '',
      '──────────────────────────────',
      '❯',
      '──────────────────────────────',
    ].join('\n');

    const cursorOwned = parseClaudeScreenState(screen, { cursor: { x: 2, y: 4 } });
    expect(cursorOwned.composerContent).toBe('');
    expect(cursorOwned.composerCursorRelation).toBe('at_content_start');
    expect(cursorOwned.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(resolveClaudeScreenInFlightSteerVeto(cursorOwned)).toBeNull();

    const cursorElsewhere = parseClaudeScreenState(screen, { cursor: { x: 2, y: 1 } });
    expect(cursorElsewhere.composerCursorRelation).toBeNull();
    expect(cursorElsewhere.unrecognizedConfirmationDialogVisible).toBe(true);

    const cursorUnavailable = parseClaudeScreenState(screen);
    expect(cursorUnavailable.unrecognizedConfirmationDialogVisible).toBe(true);
    expect(resolveClaudeScreenInFlightSteerVeto(cursorUnavailable)).toBe('unrecognized_confirmation_dialog');
  });

  it.each([
    { composer: '❯ ', cursorX: 2, draft: '' },
    { composer: '│ ❯ my unfinished draft │', cursorX: 23, draft: 'my unfinished draft' },
  ])('distinguishes a focused chooser artifact from the separate cursor-proven bordered composer: $composer', ({ composer, cursorX, draft }) => {
    const screen = [
      'Allow external CLAUDE.md file imports?',
      '',
      '❯ No, disable external imports',
      '  Yes, allow external imports',
      '',
      'Enter to confirm · Esc to cancel',
      '',
      '──────────────────────────────',
      composer,
      '──────────────────────────────',
    ].join('\n');

    const composerOwned = parseClaudeScreenState(screen, { cursor: { x: cursorX, y: 8 } });
    expect(composerOwned.composerContent).toBe(draft);
    expect(composerOwned.composerCursorRelation).toBe(draft ? 'inside_or_after_content' : 'at_content_start');
    expect(composerOwned.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(composerOwned.unrecognizedConfirmationDialog).toBeNull();
    expect(composerOwned.userDraftPresent).toBe(Boolean(draft));
    expect(isClaudeScreenReadyForInput(composerOwned)).toBe(!draft);
    expect(isSafeWindowForSlashControl(composerOwned)).toBe(!draft);
    expect(isSafeWindowForModeCycle(composerOwned)).toBe(!draft);
    expect(resolveClaudeScreenInFlightSteerVeto(composerOwned)).toBe(draft ? 'user_draft' : null);

    for (const state of [
      parseClaudeScreenState(screen, { cursor: { x: 2, y: 2 } }),
      parseClaudeScreenState(screen),
    ]) {
      expect(state.unrecognizedConfirmationDialogVisible).toBe(true);
      expect(state.unrecognizedConfirmationDialog?.options).toEqual([
        { choice: 'option_1', label: 'No, disable external imports' },
        { choice: 'option_2', label: 'Yes, allow external imports' },
      ]);
      expect(isClaudeScreenReadyForInput(state)).toBe(false);
      expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('unrecognized_confirmation_dialog');
    }
  });

  it('does not let stale incomplete selection-shaped output override a cursor-proven idle DIM suggestion', () => {
    // Semantic port of Remote runner pid 57509 evidence. Dev keeps its plugin-native screen owner:
    // a prior incomplete selection-shaped row cannot turn the exact active composer into a dialog.
    const screen = [
      '❯ 1. completed transcript output, not a chooser',
      '',
      '\x1b[38;2;255;255;255m⏺\x1b[39m QA_SWIFT_DIALOG_TRIGGER_DONE',
      '',
      '\x1b[38;2;153;153;153m✻\x1b[39m \x1b[38;2;153;153;153mChurned for 24s\x1b[39m',
      '',
      '\x1b[38;2;136;136;136m────────────────────────────────────────────────',
      '\x1b[39m❯ \x1b[2mrun it\x1b[0m',
      '\x1b[38;2;136;136;136m────────────────────────────────────────────────',
      '\x1b[39m',
      '  \x1b[38;2;255;193;7m⏵⏵ auto mode on\x1b[38;2;153;153;153m (shift+tab to cycle) · ← for agents\x1b[39m',
    ].join('\n');
    const state = parseClaudeScreenState(screen, { cursor: { x: 2, y: 7 } });

    expect(state.composerContent).toBe('');
    expect(state.userDraftPresent).toBe(false);
    expect(state.unrecognizedConfirmationDialog).toBeNull();
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(isClaudeScreenReadyForInput(state)).toBe(true);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBeNull();
  });

  it('vetoes in-flight steering on an unrecognized confirmation dialog (typed text would answer it)', () => {
    expect(resolveClaudeScreenInFlightSteerVeto(parseClaudeScreenState(unrecognizedDialog)))
      .toBe('unrecognized_confirmation_dialog');
  });
});

describe('safe-window predicates', () => {
  it('treats an idle interactive composer as a safe window for slash controls and mode cycling', () => {
    const state = parseClaudeScreenState('│ > │\n  ? for shortcuts');
    expect(isSafeWindowForSlashControl(state)).toBe(true);
    expect(isSafeWindowForModeCycle(state)).toBe(true);
  });

  it('vetoes slash controls and mode cycling during generation', () => {
    const state = parseClaudeScreenState('✻ Pondering… (esc to interrupt)\n│ > │');
    expect(isSafeWindowForSlashControl(state)).toBe(false);
    expect(isSafeWindowForModeCycle(state)).toBe(false);
  });

  it('vetoes controls while a user draft or slash picker is visible', () => {
    expect(isSafeWindowForSlashControl(parseClaudeScreenState('│ > user draft │'))).toBe(false);
    expect(isSafeWindowForSlashControl(parseClaudeScreenState('│ > /mod │\n  /model Switch the current model'))).toBe(false);
  });

  it('vetoes controls on an unknown/non-interactive screen', () => {
    expect(isSafeWindowForSlashControl(parseClaudeScreenState('transcript only, no composer'))).toBe(false);
    expect(isSafeWindowForModeCycle(parseClaudeScreenState('transcript only, no composer'))).toBe(false);
  });
});

// Live capture 2026-06-12 11:50 (remote-dev incident, zellij dump): the AGENTS panel
// ("← for agents", `↑/↓ to select · Enter to view`) renders its selection cursor as
// `❯ ◯ <agent-type> <title>` rows. The cursor row parsed as a composer draft → false `user_draft`
// steer veto with a misleading "clear the draft in the terminal" notice. Typing/Enter on this
// screen drives the SELECTOR, never the composer.
describe('parseClaudeScreenState — agents selection panel (ported S-4+S-5, refined semantic)', () => {
  const AGENTS_PANEL = [
    '─────────────────────────────────────────────',
    '  ⏵⏵ bypass permissions on · 9 shells · ← for agents',
    '  ⏺ main                                  ↑/↓ to select · Enter to view',
    '❯ ◯ general-purpose  QA-A lane resume          51m 0s · ↓ 154.0k tokens',
    '  ◯ general-purpose  QA-B lane resume         50m 53s · ↓ 192.8k tokens',
    '  ◯ general-purpose  Stale-intent follow-up fix lane   7m 36s · ↓ 151.6k tokens',
  ].join('\n');

  it('never reads the selection cursor row as a composer draft', () => {
    const state = parseClaudeScreenState(AGENTS_PANEL);
    expect(state.userDraftPresent).toBe(false);
    expect(state.composerContent).toBeNull();
  });

  it('reports the selection list and blocks steering with a non-draft reason', () => {
    const state = parseClaudeScreenState(AGENTS_PANEL);
    expect(state.selectionListVisible).toBe(true);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('selection_list');
  });

  it('keeps controls/typing blocked while the selector is on screen', () => {
    const state = parseClaudeScreenState(AGENTS_PANEL);
    expect(isSafeWindowForSlashControl(state)).toBe(false);
    expect(isClaudeScreenReadyForInput(state)).toBe(false);
  });

  // Live capture 2026-06-12 14:0x (remote-dev incident cmq9x64qc): while background agents run,
  // Claude renders a PASSIVE tasks footer BELOW the interactive composer — `⏺ main … ↑/↓ to
  // select · Enter to view` plus non-focused `◯ <agent>` rows (no `❯` cursor row). Typing on
  // that screen drives the COMPOSER, not the footer; the bare hint under a live composer must
  // NOT veto steering (the unrefined hint-only matcher starved steering for the entire
  // background-agent wait). A focused `❯ ◯` cursor row still must.
  const BACKGROUND_AGENTS_FOOTER_WITH_COMPOSER = [
    '✻ Waiting for 3 background agents to finish',
    '',
    '─────────────────────────────────────────────',
    '❯ ',
    '─────────────────────────────────────────────',
    '  ⏵⏵ auto mode on (shift+tab to cycle) · ← for agents',
    '',
    '  ⏺ main                                  ↑/↓ to select · Enter to view',
    '  ◯ general-purpose  Analyze Pi SDK vs our plugin SDK      2m 8s · ↓ 121.5k tokens',
    '  ◯ general-purpose  W6 fix lane: apply review resolutions  1m 5s · ↓ 68.4k tokens',
  ].join('\n');

  it('does not block steering on the passive background-agents footer when the composer is interactive', () => {
    const state = parseClaudeScreenState(BACKGROUND_AGENTS_FOOTER_WITH_COMPOSER);
    expect(state.selectionListVisible).toBe(false);
    expect(state.composerContent).toBe('');
    expect(state.userDraftPresent).toBe(false);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBeNull();
  });

  it('still blocks on the footer hint when NO interactive composer is on screen (fail closed)', () => {
    const state = parseClaudeScreenState([
      '  ⏺ main                                  ↑/↓ to select · Enter to view',
      '  ◯ general-purpose  QA lane resume          51m 0s · ↓ 154.0k tokens',
    ].join('\n'));
    expect(state.selectionListVisible).toBe(true);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('selection_list');
  });

  it('still blocks when the selector cursor row is focused even with a composer visible', () => {
    const state = parseClaudeScreenState([
      '❯ ',
      '  ⏺ main                                  ↑/↓ to select · Enter to view',
      '❯ ◯ general-purpose  QA lane resume          51m 0s · ↓ 154.0k tokens',
    ].join('\n'));
    expect(state.selectionListVisible).toBe(true);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('selection_list');
  });

  it('recognizes an ASCII-focused selector row without relying on the hint footer', () => {
    const state = parseClaudeScreenState([
      '> ◯ general-purpose  QA lane resume          51m 0s · ↓ 154.0k tokens',
      '  ◯ general-purpose  Second lane             3m 4s · ↓ 12.0k tokens',
    ].join('\n'));

    expect(state.selectionListVisible).toBe(true);
    expect(state.composerContent).toBeNull();
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('selection_list');
  });

  it('does not flag a normal composer screen as a selection list', () => {
    const state = parseClaudeScreenState([
      '──────────────',
      '❯ a real draft',
      '──────────────',
      '  ⏵⏵ bypass permissions on',
    ].join('\n'));
    expect(state.selectionListVisible).toBe(false);
    expect(state.userDraftPresent).toBe(true);
  });
});

// Live capture 2026-06-12 (remote-dev C11, zellij pane 48 cols): a long composer draft
// soft-wraps onto indented continuation lines inside the composer box. Capturing only the `❯`
// line truncated the draft, so an own-injected leftover could never exact-match the own-text
// registry (guard misclassified it as a foreign draft → injection starvation).
describe('parseClaudeScreenState — soft-wrapped composer draft (ported S-2)', () => {
  const WRAPPED = [
    '⏺ BRAVO',
    '────────────────────────────────────────────────',
    '❯ QA-C11 M1: reply with exactly the word ALPHA',
    '  and nothing else',
    '────────────────────────────────────────────────',
    '  ⏵⏵ bypass permissions on (shift+tab to',
  ].join('\n');

  it('captures the FULL wrapped draft including continuation lines', () => {
    const state = parseClaudeScreenState(WRAPPED);
    expect(state.userDraftPresent).toBe(true);
    expect(state.composerContent).toBe(
      'QA-C11 M1: reply with exactly the word ALPHA\nand nothing else',
    );
  });

  it('captures wrapped drafts inside box-bordered composers as well', () => {
    const state = parseClaudeScreenState([
      '╭──────────────────────────────╮',
      '│ ❯ first wrapped segment      │',
      '│   second wrapped segment     │',
      '╰──────────────────────────────╯',
    ].join('\n'));
    expect(state.composerContent).toBe('first wrapped segment\nsecond wrapped segment');
  });

  it('captures direct-rendered multi-paragraph drafts across blank composer rows', () => {
    const state = parseClaudeScreenState([
      '────────────────────────────────────────────────',
      '❯ great, awesome! great work',
      '',
      '  but seems like a lot of texts are still not translated?',
      '  http://localhost:5173/zh-Hant',
      '────────────────────────────────────────────────',
      '  ⏵⏵ auto mode on (shift+tab to cycle)',
    ].join('\n'));

    expect(state.composerContent).toBe([
      'great, awesome! great work',
      '',
      'but seems like a lot of texts are still not translated?',
      'http://localhost:5173/zh-Hant',
    ].join('\n'));
  });

  it('keeps blank paragraph rows inside a box-bordered composer', () => {
    const state = parseClaudeScreenState([
      '╭──────────────────────────────╮',
      '│ ❯ first paragraph            │',
      '│                              │',
      '│   second paragraph           │',
      '╰──────────────────────────────╯',
    ].join('\n'));

    expect(state.composerContent).toBe('first paragraph\n\nsecond paragraph');
  });

  it('keeps single-line drafts and empty composers unchanged', () => {
    const single = parseClaudeScreenState([
      '──────────────',
      '❯ short draft',
      '──────────────',
    ].join('\n'));
    expect(single.composerContent).toBe('short draft');
    const empty = parseClaudeScreenState([
      '──────────────',
      '❯ ',
      '──────────────',
      '  ⏵⏵ bypass permissions on',
    ].join('\n'));
    expect(empty.composerContent).toBe('');
  });
});

// Live capture 2026-06-12 (remote-dev QA-B F6, Claude Code 2.1.174, zellij `dump-screen --ansi`):
// a CONTEXTUAL suggestion (`❯ check the output`) with arbitrary text — no `Try "<hint>"`
// quoting — so the only honest discriminator is the DIM (SGR 2) styling Claude Code uses for
// placeholder text. Parsing it as a user draft blocked every pending injection forever.
const ESC = String.fromCharCode(0x1b);
const CLAUDE_2_1_174_DIM_SUGGESTION_ANSI = [
  `${ESC}[m⏺ Background command "Run sleep and echo command`,
  'in background" completed (exit code 0)',
  '',
  '⏺ B2-ok',
  '',
  `${ESC}[38;2;136;136;136m────────────────────────────────────────────────${ESC}[m`,
  // Exact live byte shape: reset, glyph, SGR resets, then DIM (2) before the hint text.
  `${ESC}[m❯ ${ESC}[39m${ESC}[49m${ESC}[29m${ESC}[28m${ESC}[27m${ESC}[25m${ESC}[25m${ESC}[22m${ESC}[24m${ESC}[2m${ESC}[23mcheck the output`,
  `${ESC}[38;2;136;136;136m────────────────────────────────────────────────${ESC}[m`,
  '',
  '  ⏵⏵ accept edits on (shift+tab to cycle)',
].join('\n');

describe('parseClaudeScreenState — dim contextual suggestion placeholder (ported S-8)', () => {
  it('treats DIM-styled composer text as an EMPTY composer, not a user draft', () => {
    const state = parseClaudeScreenState(CLAUDE_2_1_174_DIM_SUGGESTION_ANSI);
    expect(state.composerContent).toBe('');
    expect(state.userDraftPresent).toBe(false);
  });

  it('keeps the dim-suggestion screen ready for input and safe for controls/steering', () => {
    const state = parseClaudeScreenState(CLAUDE_2_1_174_DIM_SUGGESTION_ANSI);
    expect(isClaudeScreenReadyForInput(state)).toBe(true);
    expect(isSafeWindowForSlashControl(state)).toBe(true);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBeNull();
  });

  it('keeps NON-dim composer text a draft even when other lines carry styling', () => {
    const typed = CLAUDE_2_1_174_DIM_SUGGESTION_ANSI.replace(
      `${ESC}[2m${ESC}[23mcheck the output`,
      `${ESC}[22m${ESC}[23mcheck the output`,
    );
    const state = parseClaudeScreenState(typed);
    expect(state.userDraftPresent).toBe(true);
    expect(state.composerContent).toBe('check the output');
  });

  it('keeps un-styled captures fail-closed: same text without ANSI stays a draft', () => {
    const plain = [
      '⏺ B2-ok',
      '',
      '────────────────────────────────────────────────',
      '❯ check the output',
      '────────────────────────────────────────────────',
    ].join('\n');
    const state = parseClaudeScreenState(plain);
    expect(state.userDraftPresent).toBe(true);
  });

  it('a dim SGR cancelled by 22 before the content does not read as placeholder', () => {
    const cancelled = CLAUDE_2_1_174_DIM_SUGGESTION_ANSI.replace(
      `${ESC}[2m${ESC}[23mcheck the output`,
      `${ESC}[2m${ESC}[22mcheck the output`,
    );
    const state = parseClaudeScreenState(cancelled);
    expect(state.userDraftPresent).toBe(true);
  });
});

// Remote-first live tmux evidence from Claude Code 2.1.217. Dev keeps the provider-native screen
// parser as its owner and ports the semantic discriminator, not Remote's host/runtime topology.
const CLAUDE_2_1_217_CURSOR_HIGHLIGHTED_SUGGESTION = readFileSync(
  join(fixturesDir, 'incident-98095-contextual-suggestion.ansi'),
  'utf8',
);

describe('parseClaudeScreenState — cursor-highlighted contextual suggestion (2.1.217, tmux)', () => {
  it('treats the mixed inverse-cursor plus dim suggestion as an EMPTY composer', () => {
    const state = parseClaudeScreenState(CLAUDE_2_1_217_CURSOR_HIGHLIGHTED_SUGGESTION, {
      cursor: { x: 2, y: 3 },
    });

    expect(state.composerContent).toBe('');
    expect(state.userDraftPresent).toBe(false);
    expect(isClaudeScreenReadyForInput(state)).toBe(true);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBeNull();
  });

  it('keeps the same visible text as a real draft when it is normal intensity and the cursor is after it', () => {
    const typed = CLAUDE_2_1_217_CURSOR_HIGHLIGHTED_SUGGESTION.replace(
      `${ESC}[7mc${ESC}[0;2mommit this${ESC}[0m`,
      `${ESC}[38;2;255;255;255mcommit this${ESC}[0m`,
    );
    const state = parseClaudeScreenState(typed, { cursor: { x: 13, y: 3 } });

    expect(state.composerContent).toBe('commit this');
    expect(state.userDraftPresent).toBe(true);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('user_draft');
  });

  it('does not treat inverse cursor position alone as placeholder evidence when the remaining text is normal', () => {
    const typedAtStart = CLAUDE_2_1_217_CURSOR_HIGHLIGHTED_SUGGESTION.replace(
      `${ESC}[0;2mommit this`,
      `${ESC}[0mommit this`,
    );
    const state = parseClaudeScreenState(typedAtStart, { cursor: { x: 2, y: 3 } });

    expect(state.composerContent).toBe('commit this');
    expect(state.userDraftPresent).toBe(true);
  });
});

const CLAUDE_2_1_179_TMUX_PLAIN_CONTEXTUAL_SUGGESTION = [
  '  Called happier (ctrl+o to expand)',
  '',
  '● Hi! How can I help you today?',
  '',
  '✻ Brewed for 7s',
  '',
  '────────────────────────────────────────────────',
  '❯ what can you help me with',
  '────────────────────────────────────────────────',
  '  Sonnet 4.6',
  '  ⏵⏵ auto mode on (shift+tab to cycle) · ← for agents',
].join('\n');

describe('parseClaudeScreenState — plain contextual suggestion with cursor proof (tmux)', () => {
  it('treats a plain visible suggestion as an EMPTY composer when the cursor is at the text start', () => {
    const state = parseClaudeScreenState(CLAUDE_2_1_179_TMUX_PLAIN_CONTEXTUAL_SUGGESTION, {
      cursor: { x: 2, y: 7 },
    });

    expect(state.composerContent).toBe('');
    expect(state.userDraftPresent).toBe(false);
    expect(isClaudeScreenReadyForInput(state)).toBe(true);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBeNull();
  });

  it('keeps long plain composer content as a draft even when the cursor is at the text start', () => {
    const longDraft = `❯ ${'real user draft '.repeat(12)}`;
    const state = parseClaudeScreenState(longDraft, { cursor: { x: 2, y: 0 } });

    expect(state.composerContent).toBe(longDraft.slice(2).trim());
    expect(state.userDraftPresent).toBe(true);
  });

  it('keeps the same plain text fail-closed as a draft without cursor evidence', () => {
    const state = parseClaudeScreenState(CLAUDE_2_1_179_TMUX_PLAIN_CONTEXTUAL_SUGGESTION);

    expect(state.composerContent).toBe('what can you help me with');
    expect(state.userDraftPresent).toBe(true);
  });

  it('still trusts cursor proof when unrelated border styling exists outside the composer line', () => {
    const styledChrome = CLAUDE_2_1_179_TMUX_PLAIN_CONTEXTUAL_SUGGESTION
      .replaceAll('────────────────────────────────────────────────', `${ESC}[38;2;136;136;136m────────────────────────────────────────────────${ESC}[m`);
    const state = parseClaudeScreenState(styledChrome, { cursor: { x: 2, y: 7 } });

    expect(state.composerContent).toBe('');
    expect(state.userDraftPresent).toBe(false);
  });

  it('keeps the same plain text a draft when the cursor is after the visible content', () => {
    const state = parseClaudeScreenState(CLAUDE_2_1_179_TMUX_PLAIN_CONTEXTUAL_SUGGESTION, {
      cursor: { x: 27, y: 7 },
    });

    expect(state.composerContent).toBe('what can you help me with');
    expect(state.userDraftPresent).toBe(true);
  });
});

describe('parseClaudeScreenState — bash mode prompt (2.1.301)', () => {
  const RULE = '────────────────────────────────────────────────';
  const FOOTER = '  ! for shell mode';
  const STAGED = ['', RULE, '!  echo hi', RULE, FOOTER].join('\n');
  const EMPTY = ['', RULE, '! Try "fix typecheck errors"', RULE, FOOTER].join('\n');

  it('exposes the command staged after a pasted "! cmd" as shellComposerContent', () => {
    expect(parseClaudeScreenState(STAGED).shellComposerContent).toBe('echo hi');
  });

  it('never reads the "! for shell mode" footer hint as the prompt line', () => {
    const state = parseClaudeScreenState(EMPTY);
    expect(state.shellComposerContent).toBe('Try "fix typecheck errors"');
    expect(state.shellComposerContent).not.toBe('for shell mode');
  });

  it('reads the bottom bash-mode prompt line, not an earlier "!" line', () => {
    const state = parseClaudeScreenState([
      '! earlier line in the scrollback',
      RULE,
      '!  git status',
      RULE,
      FOOTER,
    ].join('\n'));
    expect(state.shellComposerContent).toBe('git status');
  });

  it('is not a message composer: no readiness, control window or steering on a bash-mode prompt', () => {
    for (const screen of [STAGED, EMPTY]) {
      for (const context of [undefined, { cursor: { x: 2, y: 2 } }]) {
        const state = parseClaudeScreenState(screen, context);
        expect(state.composerContent).toBeNull();
        expect(isClaudeScreenReadyForInput(state)).toBe(false);
        expect(isSafeWindowForSlashControl(state)).toBe(false);
        expect(isSafeWindowForModeCycle(state)).toBe(false);
        expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('no_interactive_composer');
      }
    }
  });

  it('leaves normal mode untouched: a "!" line without the bash-mode footer is not a prompt', () => {
    const normal = parseClaudeScreenState([
      '! warning: not a prompt',
      RULE,
      '❯ a real draft',
      RULE,
      '  ⏵⏵ bypass permissions on',
    ].join('\n'));
    expect(normal.composerContent).toBe('a real draft');
    expect(normal.shellComposerContent).toBeNull();
    expect(parseClaudeScreenState('! warning: not a prompt').shellComposerContent).toBeNull();
  });

  it('selects one active input instead of retaining an older empty message composer', () => {
    const state = parseClaudeScreenState(['❯ ', RULE, STAGED].join('\n'));
    expect(state.composerContent).toBeNull();
    expect(state.shellComposerContent).toBe('echo hi');
    expect(isClaudeScreenReadyForInput(state)).toBe(false);
    expect(isSafeWindowForSlashControl(state)).toBe(false);
    expect(isSafeWindowForModeCycle(state)).toBe(false);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('no_interactive_composer');
  });
});


describe('native question control exclusion', () => {
  it('reserves a provider native question for its correlated answer owner', () => {
    const screen = readFileSync(new URL('./tuiControls/__fixtures__/claude-2.1.304-question-single.txt', import.meta.url), 'utf8');
    const state = parseClaudeScreenState(screen);
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(state.inputBoxInteractive).toBe(false);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('native_question');
  });
});


describe('native permission classifier ownership', () => {
  const write = [
    '──────────────────', ' Create file', ' native-write-probe.txt', '  1 native write probe',
    ' Do you want to create native-write-probe.txt?', ' ❯ 1. Yes',
    '   2. Yes, and switch to accept edits (auto-approve file edits and common file commands) for this session',
    '      (shift+tab)', '   3. No', '', ' Esc to cancel · Tab to amend',
  ].join('\n');
  it.each(['Write', 'ExitPlanMode'])('keeps known %s permissions out of the generic dialog publisher', (tool) => {
    const screen = tool === 'Write' ? write
      : readFileSync(new URL('./tuiControls/__fixtures__/claude-2.1.304-plan-exit.txt', import.meta.url), 'utf8');
    const state = parseClaudeScreenState(screen);
    expect(state.permissionPromptVisible).toBe(true);
    expect(state.unrecognizedConfirmationDialogVisible).toBe(false);
    expect(resolveClaudeScreenInFlightSteerVeto(state)).toBe('permission_prompt');
  });
});
