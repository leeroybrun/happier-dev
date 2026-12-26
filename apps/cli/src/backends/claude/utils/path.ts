import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

import { expandHomeDirPath } from '@happier-dev/cli-common/providers';

import { resolveConfiguredClaudeConfigDir } from './resolveConfiguredClaudeConfigDir';

const CLAUDE_PROJECT_ID_MAX_LENGTH = 120;
const CLAUDE_PROJECT_ID_HASH_LENGTH = 16;
const CLAUDE_PROJECT_ID_PREFIX_LENGTH = 48;
const CLAUDE_MEMORY_PROJECT_ID_MAX_LENGTH = 200;

function sanitizeClaudeProjectId(value: string): string {
  return value.replace(/[^a-zA-Z0-9-]/g, '-');
}

function resolveShortClaudeProjectId(resolvedWorkingDirectory: string): string {
  const directoryName = sanitizeClaudeProjectId(basename(resolvedWorkingDirectory).trim()) || 'workspace';
  const shortDirectoryName = directoryName.slice(0, CLAUDE_PROJECT_ID_PREFIX_LENGTH).replace(/^-+|-+$/g, '') || 'workspace';
  const digest = createHash('sha256').update(resolvedWorkingDirectory, 'utf8').digest('hex').slice(0, CLAUDE_PROJECT_ID_HASH_LENGTH);
  return `${shortDirectoryName}-${digest}`;
}

function resolveWorkingDirectoryForClaudeProjectId(workingDirectory: string): string {
  const resolvedWorkingDirectory = resolve(workingDirectory);
  try {
    return realpathSync(resolvedWorkingDirectory);
  } catch {
    return resolvedWorkingDirectory;
  }
}

export function resolveClaudeProjectId(workingDirectory: string): string {
  const resolvedWorkingDirectory = resolveWorkingDirectoryForClaudeProjectId(workingDirectory);
  const projectId = sanitizeClaudeProjectId(resolvedWorkingDirectory);
  if (projectId.length <= CLAUDE_PROJECT_ID_MAX_LENGTH) {
    return projectId;
  }
  return resolveShortClaudeProjectId(resolvedWorkingDirectory);
}

/** Claude keeps one memory folder per repository, so subfolders and worktrees use the main checkout. */
function resolveClaudeMemoryProjectRoot(workingDirectory: string): string {
  for (let directory = workingDirectory; ; directory = dirname(directory)) {
    const gitPath = join(directory, '.git');
    const git = statSync(gitPath, { throwIfNoEntry: false });
    if (git?.isDirectory()) return directory;
    if (git) {
      const gitDir = resolve(directory, readFileSync(gitPath, 'utf8').replace(/^gitdir:/, '').trim());
      const commonDirFile = join(gitDir, 'commondir');
      // A submodule has its own Git folder and no commondir file.
      if (!statSync(commonDirFile, { throwIfNoEntry: false })) return directory;
      const commonDir = realpathSync(resolve(gitDir, readFileSync(commonDirFile, 'utf8').trim()));
      return basename(commonDir) === '.git' ? dirname(commonDir) : commonDir;
    }
    if (dirname(directory) === directory) return workingDirectory;
  }
}

/** The folder below `projects` that holds Claude's memory, or null when Claude shortens the name with its own hash. */
export function resolveClaudeMemoryProjectId(workingDirectory: string): string | null {
  const root = resolveClaudeMemoryProjectRoot(realpathSync(resolve(workingDirectory)));
  const projectId = sanitizeClaudeProjectId(root);
  return projectId.length <= CLAUDE_MEMORY_PROJECT_ID_MAX_LENGTH ? projectId : null;
}

export function getProjectPath(workingDirectory: string, claudeConfigDirOverride?: string | null) {
  const claudeConfigDirRaw = typeof claudeConfigDirOverride === 'string' ? claudeConfigDirOverride.trim() : '';
  const claudeConfigDir = claudeConfigDirRaw.length > 0
    ? expandHomeDirPath(claudeConfigDirRaw, process.env) || claudeConfigDirRaw
    : resolveConfiguredClaudeConfigDir({ env: process.env });
  return join(claudeConfigDir, 'projects', resolveClaudeProjectId(workingDirectory));
}
