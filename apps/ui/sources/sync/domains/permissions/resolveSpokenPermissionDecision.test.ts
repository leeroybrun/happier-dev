import { describe, expect, it } from 'vitest';

import { resolveSpokenPermissionDecision } from './resolveSpokenPermissionDecision';

describe('spoken permission interpretation', () => {
    it.each([
        ['YES ALLOW THE COMMAND', 'approved'],
        ['Yes, this once', 'approved'],
        ['Yes, just this once', 'approved'],
        ['Allow it just this once', 'approved'],
        ['Just this once', 'approved'],
        ['Allow it once', 'approved'],
        ['Allow once', 'approved'],
        ['Always allow', 'localPersistent'],
        ['Yes, always', 'localPersistent'],
        ['Always allow it', 'localPersistent'],
        ['Yes, always allow it', 'localPersistent'],
        ['Always allow this command', 'localPersistent'],
        ['Always', 'localPersistent'],
        ['Please always allow this command', 'localPersistent'],
        ['for this Session', 'session'],
        ['Yes, for this session', 'session'],
        ['Yes, allow it for this session', 'session'],
        ['Yes, allow it for this session, please', 'session'],
        ['Always allow, but only once', null],
        ['yes but not always', null],
        ["NO, DON'T ALLOW THE COMMAND", 'denied'],
        ['Yes, approve this command please.', 'approved'],
        ['Please do not approve this command.', 'denied'],
        ['NO BUT', 'denied'],
        ["No, don't run it", 'denied'],
        ['NO DO NOT RUN IT I', 'denied'],
        ['Please do not run the command.', 'denied'],
        ['NO DO NOT RUN IT I CHANGED MY MIND ALLOW IT', null],
        ["Yes, don't run it", null],
        ['NO BUT ALLOW IT', null],
        ["Yes, don't allow the command.", null],
        ['No, allow the command.', null],
        ['Should I allow the command?', null],
        ['', null],
    ] as const)('interprets %j as %s', (text, expected) => {
        expect(resolveSpokenPermissionDecision(text, { yes: 'Yes', no: 'No' })).toBe(expected);
    });

    it('retains localized plain answers', () => {
        const labels = { yes: 'Oui', no: 'Non' };
        expect(resolveSpokenPermissionDecision('OUI!', labels)).toBe('approved');
        expect(resolveSpokenPermissionDecision('Non.', labels)).toBe('denied');
    });

    it('recognizes the localized label for an individual choice', () => {
        expect(resolveSpokenPermissionDecision('Autoriser pour cette session.', {
            yes: 'Oui', no: 'Non', choices: [{ id: 'keep', label: 'Autoriser pour cette session' }],
        })).toEqual({ choiceIds: ['keep'] });
    });
});
