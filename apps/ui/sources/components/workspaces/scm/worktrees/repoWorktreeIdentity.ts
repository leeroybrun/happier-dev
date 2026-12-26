import { readWorkspacePathSpellingV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
export type RepoWorktreeIdentityRow = Readonly<{
    id?: string;
    path: string;
    isPrunable?: boolean;
}>;

function normalizeComparableString(rawValue: string | null | undefined): string {
    return String(rawValue ?? '').trim();
}

function isVisibleWorktree(row: RepoWorktreeIdentityRow): boolean {
    return row.isPrunable !== true && readWorkspacePathSpellingV1(row.path) !== null;
}

export function findVisibleRepoWorktreeById<T extends RepoWorktreeIdentityRow>(
    rows: ReadonlyArray<T> | null | undefined,
    worktreeId: string | null | undefined,
): T | null {
    const normalizedId = normalizeComparableString(worktreeId);
    if (!normalizedId || !Array.isArray(rows)) return null;
    return rows.find((row) => isVisibleWorktree(row) && normalizeComparableString(row.id) === normalizedId) ?? null;
}

export function findVisibleRepoWorktreeByPath<T extends RepoWorktreeIdentityRow>(
    rows: ReadonlyArray<T> | null | undefined,
    worktreePath: string | null | undefined,
): T | null {
    const normalizedPath = readWorkspacePathSpellingV1(worktreePath);
    if (!normalizedPath || !Array.isArray(rows)) return null;
    return rows.find((row) => row.isPrunable !== true && readWorkspacePathSpellingV1(row.path) === normalizedPath) ?? null;
}
