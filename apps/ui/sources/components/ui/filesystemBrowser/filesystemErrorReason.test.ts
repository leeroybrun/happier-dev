import { describe, expect, it } from 'vitest';

import { t } from '@/text';
import {
  isFilesystemErrorRetryable,
  resolveFilesystemErrorReason,
} from './filesystemErrorReason';

describe('resolveFilesystemErrorReason', () => {
  it('names a Machine whose Happier cannot serve the listing instead of a generic failure, and keeps Retry (RU2 19:25Z)', () => {
    expect(resolveFilesystemErrorReason('unsupported_action')).toBe(
      t('errors.machineActionUnsupported'),
    );
    expect(resolveFilesystemErrorReason('unsupported_action')).not.toBe(
      t('errors.operationFailed'),
    );
    // Updating the Machine and retrying is the recovery, so Retry stays offered.
    expect(isFilesystemErrorRetryable('unsupported_action')).toBe(true);
  });

  it('asks the Machine owner to update Happier when managed listing requires an upgrade', () => {
    expect(resolveFilesystemErrorReason('daemon_upgrade_required')).toBe(t('machine.lockedReason.upgradeRequired'));
  });

  it('says that the server of a folder is out of reach', () => {
    expect(resolveFilesystemErrorReason('workspace_target_unavailable')).toBe(t('files.pane.workspaceUnavailableReason'));
  });
});
