import { commandExists } from '../proc/commands.mjs';

function formatMissingTool({ name, why, install }) {
  return [`- ${name}: ${why}`, ...(install?.length ? install.map((l) => `  ${l}`) : [])].join('\n');
}

export async function assertCliPrereqs({
  git = false,
  pnpm = false,
} = {}) {
  const missing = [];

  if (git) {
    const hasGit = await commandExists('git');
    if (!hasGit) {
      const install =
        process.platform === 'darwin'
          ? ['Install Xcode Command Line Tools: `xcode-select --install`', 'Or install Git via Homebrew: `brew install git`']
          : ['Install Git using your package manager (e.g. `apt install git`, `dnf install git`)'];
      missing.push({
        name: 'git',
        why: 'required for cloning + updating PR worktrees',
        install,
      });
    }
  }

  if (pnpm) {
    const haspnpm = await commandExists('pnpm');
    if (!haspnpm) {
      missing.push({
        name: 'pnpm',
        why: 'required to install dependencies',
        install: [
          'Run `node scripts/ci/setup-pnpm.mjs` from the repository',
          'Install the exact pnpm version declared in packageManager',
        ],
      });
    }
  }

  if (!missing.length) return;

  throw new Error(
    `[prereqs] missing required tools:\n` +
      `${missing.map(formatMissingTool).join('\n')}\n\n` +
      `[prereqs] After installing, re-run the command.`
  );
}
