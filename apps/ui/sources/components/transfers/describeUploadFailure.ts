import { formatHappierDataBytes } from '@happier-dev/plugin-ui/presentation';
import { getPreferredLanguage, t } from '@/text';
import type { FilesystemEffectFailureDetailsV1 } from '@happier-dev/protocol/actions/filesystemActionFamily';
import type { TransferFailureReason } from '@/sync/domains/transfers/runtime/transferRuntime';

export function describeUploadFailureReason(reason: TransferFailureReason, machineName: string): string {
    switch (reason) {
        case 'carrierUnavailable': return t('files.transfers.failureReasons.carrierUnavailable');
        case 'carrierInterrupted': return t('files.transfers.failureReasons.carrierInterrupted');
        case 'unreachable': return t('projects.checkouts.outOfReach', { machine: machineName });
        case 'declined': return t('files.transfers.failureReasons.declined');
        case 'accessRefused': return t('files.transfers.failureReasons.accessRefused');
        case 'teamSignIn': return t('files.transfers.failureReasons.teamSignIn');
        case 'updateRequired': return t('files.transfers.failureReasons.updateRequired', { machine: machineName });
        case 'executionUnavailable': return t('files.transfers.failureReasons.executionUnavailable', { machine: machineName });
        case 'permission': return t('errors.permissionDenied');
        case 'tooLarge': return t('files.transfers.failureReasons.tooLarge');
        case 'sourceUnavailable': return t('files.transfers.failureReasons.sourceUnavailable');
        case 'sessionUnavailable': return t('files.transfers.failureReasons.sessionUnavailable');
        case 'unconfirmed': return t('files.transfers.failureReasons.unconfirmed');
        case 'other': return t('files.transfers.failureReasons.other', { machine: machineName });
    }
}

export function describeUploadFailure(reason: TransferFailureReason, machineName: string, details?: FilesystemEffectFailureDetailsV1): string {
    if (details?.reason === 'upload_size_limit') {
        return t('files.transfers.failureReasons.tooLargeWithLimit', { limit: formatHappierDataBytes(details.maxBytes, { kind: 'storage', locale: getPreferredLanguage() }) });
    }
    return `${t('files.transfers.uploadFailed')} · ${describeUploadFailureReason(reason, machineName)}`;
}
