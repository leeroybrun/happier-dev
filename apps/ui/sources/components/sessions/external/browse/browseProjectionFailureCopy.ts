import { ACCOUNT_MODE_DOWNGRADE_UNVERIFIED } from '@happier-dev/protocol/account/encryptionMode';
import { KEEP_ENCRYPTION_KEYS_COMMAND } from '@/sync/domains/machines/machineDaemonRpcErrors';
import type { DaemonProjectionHydrationDiagnostic, MachineContributionRegistryProjectionFailureReason } from '@/sync/ops/machineContributionRegistryProjection';
import { t } from '@/text';

export type BrowseProjectionFailureCopy = Readonly<{
    title: string;
    reason: string;
    /** The typed projection reason, for the card's collapsed Details only. */
    diagnosticCode: string | null;
    diagnosticDetail?: string;
}>;

/**
 * What to say when a Machine's integration projection could not be read. The typed reason picks the
 * next step the person can take: wait for the Machine's Happier service, update it, regain access, or
 * retry a response this device could not read. A failure is never worded as "nothing available".
 */
export function resolveBrowseProjectionFailureCopy(input: Readonly<{
    phase: 'unsupported' | 'error';
    failureReason?: MachineContributionRegistryProjectionFailureReason;
    diagnostic?: DaemonProjectionHydrationDiagnostic;
    /** The Machine's name, or null for "this machine". */
    machineName: string | null;
    /** Someone else's Machine: only its owner can confirm an encryption change there. */
    machineShared?: boolean;
}>): BrowseProjectionFailureCopy {
    const machine = input.machineName ?? t('externalSessions.browseThisMachine');
    const diagnosticCode = input.failureReason ?? (input.phase === 'unsupported' ? 'not-supported' : null);
    switch (diagnosticCode) {
        case 'update-required':
            return {
                title: t('externalSessions.browseUpdateNeededTitle', { machine }),
                reason: t('externalSessions.browseUpdateNeededBody'),
                diagnosticCode,
            };
        case 'not-supported':
            return {
                title: t('externalSessions.browseRouteUnavailableTitle'),
                reason: t('externalSessions.browseMachineUnsupportedBody', { machine }),
                diagnosticCode,
            };
        case 'access-denied':
        case 'authentication-required':
        case 'authentication-unavailable':
            return {
                title: t('externalSessions.browseAccessRefusedTitle', { machine }),
                reason: t('externalSessions.browseAccessRefusedBody'),
                diagnosticCode,
            };
        case ACCOUNT_MODE_DOWNGRADE_UNVERIFIED:
            return input.machineShared ? {
                title: t('externalSessions.browseUnreadableTitle', { machine }),
                reason: t('machineDetailPage.recovery.enrollmentMember'),
                diagnosticCode,
            } : {
                title: t('externalSessions.browseEncryptionConfirmTitle', { machine }),
                reason: t('externalSessions.browseEncryptionConfirmBody', { command: KEEP_ENCRYPTION_KEYS_COMMAND }),
                diagnosticCode,
            };
        case 'invalid-response':
        case 'encryption-unavailable': {
            const { deferredHydrationRejection, deferredProjectionIssuePaths } = input.diagnostic ?? {};
            return {
                title: t('externalSessions.browseUnreadableTitle', { machine }),
                reason: t('externalSessions.browseUnreadableBody'),
                diagnosticCode,
                ...(deferredHydrationRejection ? {
                    diagnosticDetail: [deferredHydrationRejection, ...(deferredProjectionIssuePaths ?? [])].join('\n'),
                } : {}),
            };
        }
        default:
            return {
                title: t('externalSessions.browseCantReachTitle', { machine }),
                // Hedged on purpose: a failed read says nothing about whether the Machine is online.
                reason: t('newSession.daemonRpcUnavailableBody'),
                diagnosticCode,
            };
    }
}
