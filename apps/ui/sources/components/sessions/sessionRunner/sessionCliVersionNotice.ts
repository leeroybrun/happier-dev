import { t } from '@/text';
import {
  getVersionSupportState,
  MINIMUM_CLI_VERSION,
} from '@/utils/system/versionUtils';

/** The command a person runs on the Machine to bring its Happier CLI up to date. */
export const SESSION_CLI_UPDATE_COMMAND = 'happier self update';

export type SessionCliVersionNotice = Readonly<{
  title: string;
  reason: string;
  command: string;
}>;

/** Shared copy for the Session composer, Session Info and computer rows. */
export function resolveSessionCliVersionNotice(
  input: Readonly<{
    version?: string | null;
    machineVersion?: string | null;
    machineLabel: string | null | undefined;
  }>,
): SessionCliVersionNotice | null {
  const machineSupport = getVersionSupportState(input.machineVersion?.trim());
  const support = machineSupport === 'unknown' ? getVersionSupportState(input.version?.trim()) : machineSupport;
  if (support !== 'unsupported') return null;
  return {
    title: input.machineLabel
      ? t('sessionPages.info.cliNoticeTitle', { machine: input.machineLabel })
      : t('sessionInfo.cliVersionOutdated'),
    reason: t('sessionPages.info.cliNoticeReason', {
      version: MINIMUM_CLI_VERSION,
      command: SESSION_CLI_UPDATE_COMMAND,
    }),
    command: SESSION_CLI_UPDATE_COMMAND,
  };
}
