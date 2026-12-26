import { lazyZodSchema } from '../lazyZodSchema.js';
import { z } from '../zodRuntimePolicy.js';

/** Checks whether a path uses POSIX absolute syntax (excluding Windows UNC `//` when platform is unspecified). */
export function isPosixAbsoluteWorkspacePathV1(value: string, platform?: 'win32' | 'posix' | null): boolean {
  return value.startsWith('/') && (platform === 'posix' || (platform == null && !value.startsWith('//')));
}

/** Recognizes drive and UNC paths. A single leading backslash is ambiguous across hosts. */
export function isWindowsAbsoluteWorkspacePathV1(value: string): boolean {
  return /^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+)/u.test(value);
}

/** Retains the spelling of a POSIX absolute or home-relative path until target resolution. */
export function readWorkspacePathSpellingV1(value: unknown, platform?: 'win32' | 'posix' | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const nativeHomeRelative = platform !== 'win32' && (value.startsWith('~/') || value.startsWith('~\\'));
  return isPosixAbsoluteWorkspacePathV1(value, platform) || nativeHomeRelative ? value : trimmed;
}

export const WorkspacePathSpellingV1Schema = lazyZodSchema(() => z.string().check(
  z.overwrite(value => readWorkspacePathSpellingV1(value) ?? ''),
  z.minLength(1),
));
