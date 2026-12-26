import { banner, dim, helpFormatter, sectionTitle } from '@happier-dev/cli-common/output';

import type { CommandSurfaceDescriptorInput } from '@/agent/runtime/registry/commandContracts';

const HELP_LABEL_WIDTH = 27;

const EXAMPLES = [
  { label: 'happier', description: 'Start session' },
  { label: 'happier --refresh-settings', description: 'Force-refresh account settings before starting' },
  { label: 'happier --launch-profile my-preset', description: 'Start with a preset. Replace my-preset with its name or ID.' },
  { label: 'happier --auth cs:my-profile', description: 'Start with Connected Services. Replace my-profile with your profile or pool ID.' },
  { label: 'happier --auth native', description: 'Start with native provider authentication' },
  { label: 'happier opencode --auto', description: 'Automatically approve reads and edits', detail: 'Alias for --permission-mode auto; other tools may still require approval. Use --yolo for full access.' },
  { label: 'happier --yolo', description: 'Start with bypassing permissions', detail: 'happier sugar for --dangerously-skip-permissions' },
  { label: 'happier auth login --force', description: 'Authenticate' },
  { label: 'happier profiles list', description: 'List available Agent profiles' },
  { label: 'happier spawn --title "My session" --prompt "Hello"', description: 'Create a scripted session' },
  { label: 'happier doctor', description: 'Run diagnostics' },
] as const;

export function renderRootHelpText(entries: readonly CommandSurfaceDescriptorInput[]): string {
  const helpEntries = entries.filter((entry) => typeof entry.rootHelpLabel === 'string');
  const usage = helpFormatter.renderRows(
    helpEntries.map((entry) => ({
      label: entry.rootHelpLabel ?? '',
      description: entry.rootHelpDescription ?? '',
      ...(entry.rootHelpDetail ? { detail: entry.rootHelpDetail } : {}),
    })),
    { labelWidth: HELP_LABEL_WIDTH },
  );
  const examples = helpFormatter.renderRows(EXAMPLES, { labelWidth: HELP_LABEL_WIDTH });
  return `
${banner('Happier', { subtitle: 'Run, watch and steer your coding agents from any device.' })}

${sectionTitle('Usage')}
${usage}

${sectionTitle('Examples')}
${examples}

${sectionTitle('Server selection')} ${dim('(global flags; prefix-only; no persistence)')}
  happier --server <name-or-id> ...
  happier --server-url <url> [--local-server-url <url>] [--webapp-url <url>] ...

${sectionTitle('API Token authentication')} ${dim('(global; prefix-only; never persisted)')}
  happier --api-token <token> ...
  HAPPIER_TOKEN=<token> happier ...
  ${dim('Create API Tokens in Settings. They authorize broad account automation, not present-user approvals or security controls.')}
`;
}

