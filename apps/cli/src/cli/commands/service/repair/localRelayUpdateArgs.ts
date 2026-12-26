import type { LocalRelayEntry } from '@/diagnostics/doctorRepair';

export function localRelayUpdateArgs(entry: Pick<LocalRelayEntry, 'releaseChannel' | 'mode'>): string[] {
  return ['relay', 'host', 'install', '--channel', entry.releaseChannel, '--mode', entry.mode, '--preserve-active-server'];
}
