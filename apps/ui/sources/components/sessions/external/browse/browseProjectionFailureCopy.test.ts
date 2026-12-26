import { describe, expect, it } from 'vitest';

import { ACCOUNT_MODE_DOWNGRADE_UNVERIFIED } from '@happier-dev/protocol/account/encryptionMode';

import { t } from '@/text';

import { resolveBrowseProjectionFailureCopy } from './browseProjectionFailureCopy';

describe('resolveBrowseProjectionFailureCopy', () => {
    const titleFor = (failureReason?: Parameters<typeof resolveBrowseProjectionFailureCopy>[0]['failureReason']) =>
        resolveBrowseProjectionFailureCopy({ phase: 'error', failureReason, machineName: 'Devin box' }).title;

    it('chooses a distinct next step for each class of typed failure', () => {
        const titles = new Set([
            titleFor('transport-error'),
            titleFor('update-required'),
            titleFor('access-denied'),
            titleFor('invalid-response'),
        ]);
        expect(titles.size).toBe(4);
        expect(titleFor('timeout')).toBe(titleFor('request-failed'));
        expect(titleFor('authentication-required')).toBe(titleFor('access-denied'));
        expect(titleFor(undefined)).toBe(titleFor('error'));
    });

    it.each([
        { deferredHydrationRejection: 'projection-parse', deferredProjectionIssuePaths: ['projection.agentsById.*.connectedAccounts[]'] },
        { deferredHydrationRejection: 'projection-digest-mismatch' },
    ] as const)('carries $deferredHydrationRejection in Browse Details', diagnostic => {
        expect(resolveBrowseProjectionFailureCopy({
            phase: 'error', failureReason: 'invalid-response', machineName: 'Devin box', diagnostic,
        })).toMatchObject({
            title: titleFor('invalid-response'),
            diagnosticCode: 'invalid-response',
            diagnosticDetail: diagnostic.deferredHydrationRejection === 'projection-parse'
                ? 'projection-parse\nprojection.agentsById.*.connectedAccounts[]'
                : 'projection-digest-mismatch',
        });
    });

    it('never claims the Machine has nothing, names it, and keeps the typed reason out of the sentence', () => {
        const copy = resolveBrowseProjectionFailureCopy({ phase: 'error', failureReason: 'access-denied', machineName: null });
        expect(copy.title).toContain('this machine');
        expect(`${copy.title} ${copy.reason}`).not.toContain('access-denied');
        expect(copy.diagnosticCode).toBe('access-denied');
        expect(`${copy.title} ${copy.reason}`.toLowerCase()).not.toContain('no integrations');
    });

    it.each([
        { phase: 'unsupported' },
        { phase: 'error', failureReason: 'not-supported' },
    ] as const)('presents a missing Browse projection as unavailable ($phase)', refusal => {
        expect(resolveBrowseProjectionFailureCopy({ ...refusal, machineName: 'Devin box' })).toMatchObject({
            title: t('externalSessions.browseRouteUnavailableTitle'),
            diagnosticCode: 'not-supported',
        });
    });

    it.each(['access-denied', 'update-required'] as const)('keeps %s even in the unsupported phase', failureReason => {
        expect(resolveBrowseProjectionFailureCopy({
            phase: 'unsupported', failureReason, machineName: 'Devin box',
        })).toMatchObject({ title: titleFor(failureReason), diagnosticCode: failureReason });
    });

    it('asks for the encryption change to be confirmed on that Machine, not for a retry or an update', () => {
        const copy = resolveBrowseProjectionFailureCopy({
            phase: 'error', failureReason: ACCOUNT_MODE_DOWNGRADE_UNVERIFIED, machineName: 'Devin box',
        });
        expect(new Set([copy.title, titleFor('invalid-response'), titleFor('update-required'), titleFor('error')]).size).toBe(4);
        expect(copy.reason).toContain('happier auth keep-encryption-keys');
        expect(copy.diagnosticCode).toBe(ACCOUNT_MODE_DOWNGRADE_UNVERIFIED);
    });

    it('sends a member of a shared Machine to its owner, never to a command they cannot run', () => {
        const copy = resolveBrowseProjectionFailureCopy({
            phase: 'error', failureReason: ACCOUNT_MODE_DOWNGRADE_UNVERIFIED, machineName: 'Devin box', machineShared: true,
        });
        expect(copy.reason).toBe(t('machineDetailPage.recovery.enrollmentMember'));
        expect(`${copy.title} ${copy.reason}`).not.toContain('keep-encryption-keys');
    });
});
