import type { AccountJsonKvCollectionPort } from '@happier-dev/protocol/todos/todoActionOperationsV1';
import type { AuthCredentials } from '@/auth/storage/tokenStorage';
import { kvBulkGet, kvGet, kvList, kvMutate, type KvItem } from '@/sync/api/account/apiKv';
import type { ServerFetch } from '@/sync/http/client';
import { resolveTodoAccountStorageContext } from './todoOps';
import { openUiAccountKvJsonRow, sealUiAccountKvJsonValue } from '@/sync/ops/account/accountKvJsonTransport';
import { parseTodoStoredContent, toTodoStoredContentUnavailableError } from './todoStoredContent';
import type { TaskResourceEncryption } from '@/sync/encryption/taskResourceCrypto';

/** Reuses Todo's released envelope and authoritative Account-mode admission. */
export function createTodoAccountKvTransport(args: Readonly<{
  credentials: AuthCredentials; request: ServerFetch; requireCurrent: () => void;
  serverId?: string; signal?: AbortSignal; resolveEncryption?: () => Promise<TaskResourceEncryption | null>;
}>): AccountJsonKvCollectionPort {
  const context = async (usage: 'identity' | 'fresh-authority') => {
    args.requireCurrent();
    const encryption = await args.resolveEncryption?.();
    args.requireCurrent();
    const value = await resolveTodoAccountStorageContext(args.credentials, {
      request: args.request, usage, serverId: args.serverId, signal: args.signal,
      ...(args.resolveEncryption ? { encryption: encryption ?? null } : {}),
    });
    args.requireCurrent();
    return value;
  };
  const openRow = async (key: string, row: KvItem | null | undefined, admitted: Awaited<ReturnType<typeof context>>) => {
    if (!row) return { value: null, version: -1 };
    const opened = await openUiAccountKvJsonRow({ credentials: args.credentials, row, context: admitted, requireCurrent: args.requireCurrent });
    return { ...opened, value: opened.tombstone ? null : parseTodoStoredContent(key, opened.value, true).value };
  };
  return {
    read: async key => {
      const admitted = await context('identity');
      const row = await kvGet(args.credentials, key, { request: args.request, retry: 'none' });
      args.requireCurrent();
      return await openRow(key, row, admitted);
    },
    readMany: async keys => {
      const unique = [...new Set(keys)];
      const result = new Map<string, Readonly<{ value: unknown; version: number }>>();
      if (unique.length === 0) return result;
      const admitted = await context('identity');
      const { values } = await kvBulkGet(args.credentials, unique, { request: args.request, retry: 'none' });
      args.requireCurrent();
      const byKey = new Map(values.map(row => [row.key, row]));
      for (const key of unique) {
        result.set(key, await openRow(key, byKey.get(key), admitted));
      }
      return result;
    },
    list: async prefix => {
      const admitted = await context('identity');
      const rows: { key: string; value: unknown; version: number }[] = [];
      const seen = new Set<string>();
      let afterKey: string | undefined;
      for (;;) {
        const page = await kvList(args.credentials, { prefix, limit: 1000, afterKey, request: args.request, retry: 'none' });
        args.requireCurrent();
        for (const row of page.items) {
          if (!row.key.startsWith(prefix) || seen.has(row.key)) throw new Error('task_content_invalid');
          seen.add(row.key);
          const opened = await openUiAccountKvJsonRow({ credentials: args.credentials, row, context: admitted, requireCurrent: args.requireCurrent });
          if (!opened.tombstone) rows.push({ key: row.key, version: opened.version, value: parseTodoStoredContent(row.key, opened.value, true).value });
        }
        if (page.items.length < 1000) return rows;
        afterKey = page.items[page.items.length - 1]!.key;
      }
    },
    mutate: async mutations => {
      const admitted = await context('fresh-authority');
      const encoded = await Promise.all(mutations.map(async row => {
        try {
          const value = parseTodoStoredContent(row.key, row.value).value;
          return { key: row.key, version: row.version, value: await sealUiAccountKvJsonValue(args.credentials, admitted, value) };
        } catch (error) {
          throw toTodoStoredContentUnavailableError(row.key, error);
        }
      }));
      args.requireCurrent();
      const result = await kvMutate(args.credentials, encoded, { request: args.request, retry: 'none' });
      if (result.success) return result;
      args.requireCurrent();
      return { success: false, errors: await Promise.all(result.errors.map(async row => {
        const opened = await openUiAccountKvJsonRow({ credentials: args.credentials, row, context: admitted, requireCurrent: args.requireCurrent });
        return { key: row.key, version: opened.version, value: opened.tombstone ? null : parseTodoStoredContent(row.key, opened.value, true).value };
      })) };
    },
  };
}
