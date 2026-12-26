import { randomBytes } from 'node:crypto';

import { accountSettingsParse, type AccountSettings } from '@happier-dev/protocol/account/settings/accountSettings';
import { AccountSettingsPersistedObjectSchema } from '@happier-dev/protocol/account/settings/accountSettingsPersistedObject';
import {
  ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1,
  AccountEncryptionCurrentnessResponseSchema,
} from '@happier-dev/protocol/account/encryptionMode';
import {
  AccountSettingsV2GetResponseSchema,
  AccountSettingsV2UpdateResponseSchema,
} from '@happier-dev/protocol/account/settings/accountSettingsApiV2';
import {
  buildAccountStoredContentCompatibilityHttpHeadersV1,
  CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION,
} from '@happier-dev/protocol/clientCompatibility/accountStoredContentCompatibilityV1';
import { admitAccountWritePolicy,
  openAccountScopedBlobCiphertext,
  sealAccountScopedBlobCiphertext,
  type AccountScopedContentCryptoMaterial,
  type AdmittedAccountWritePolicy,
} from '@happier-dev/protocol/crypto/accountScopedCipher';

import { fetchJson } from './http';

type EncryptedAccountSettingsMaterial =
  | Readonly<{ secret: Uint8Array; material?: never }>
  | Readonly<{ secret?: never; material: AccountScopedContentCryptoMaterial }>;

export type EncryptedAccountSettingsV2Row = Readonly<{
  settings: AccountSettings;
  rawSettings: Record<string, unknown>;
  settingsVersion: number;
}>;

function resolveAccountSettingsMaterial(params: EncryptedAccountSettingsMaterial): AccountScopedContentCryptoMaterial {
  return params.material ?? { type: 'legacy', secret: params.secret };
}

export async function readEncryptedAccountWritePolicy(params: Readonly<{ baseUrl: string; token: string }>) {
  const response = await fetchJson<unknown>(`${params.baseUrl}${ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1}`, {
    headers: { Authorization: `Bearer ${params.token}` },
  });
  if (response.status !== 200) {
    throw new Error(`Failed to read Account write policy (status=${response.status})`);
  }
  const currentness = AccountEncryptionCurrentnessResponseSchema.parse(response.data);
  if (currentness.mode !== 'e2ee') throw new Error('Expected an encrypted Account write policy');
  return admitAccountWritePolicy({ mode: currentness.mode, accountScopedWriteV2At: currentness.accountScopedWriteV2At ?? null });
}

async function fetchAccountSettingsV2(params: Readonly<{
  baseUrl: string;
  token: string;
}>) {
  const response = await fetchJson<unknown>(`${params.baseUrl}/v2/account/settings`, {
    headers: { Authorization: `Bearer ${params.token}` },
    timeoutMs: 20_000,
  });
  if (response.status !== 200) {
    throw new Error(`Failed to fetch current account settings (status=${response.status})`);
  }
  const parsed = AccountSettingsV2GetResponseSchema.safeParse(response.data);
  if (!parsed.success) {
    throw new Error('Failed to parse current account settings response');
  }
  return parsed.data;
}

function openEncryptedAccountSettingsV2Row(
  current: Awaited<ReturnType<typeof fetchAccountSettingsV2>>,
  params: EncryptedAccountSettingsMaterial,
): EncryptedAccountSettingsV2Row {
  if (!current.content || current.content.t !== 'encrypted') {
    throw new Error(`Expected encrypted account settings content (received=${current.content?.t ?? 'null'})`);
  }
  const opened = openAccountScopedBlobCiphertext({
    kind: 'account_settings',
    material: resolveAccountSettingsMaterial(params),
    ciphertext: current.content.c,
  });
  const rawSettings = AccountSettingsPersistedObjectSchema.safeParse(opened?.value);
  if (!rawSettings.success) {
    throw new Error('Failed to decrypt encrypted account settings object');
  }
  return {
    settings: accountSettingsParse(rawSettings.data),
    rawSettings: rawSettings.data,
    settingsVersion: current.version,
  };
}

export async function readEncryptedAccountSettingsV2(params: Readonly<{
  baseUrl: string;
  token: string;
}> & EncryptedAccountSettingsMaterial): Promise<EncryptedAccountSettingsV2Row> {
  const current = await fetchAccountSettingsV2(params);
  return openEncryptedAccountSettingsV2Row(current, params);
}

export async function readEncryptedAccountSettingsV2OrEmpty(params: Readonly<{
  baseUrl: string;
  token: string;
}> & EncryptedAccountSettingsMaterial): Promise<EncryptedAccountSettingsV2Row> {
  const current = await fetchAccountSettingsV2(params);
  if (current.content === null) {
    return {
      settings: accountSettingsParse({}),
      rawSettings: {},
      settingsVersion: current.version,
    };
  }
  return openEncryptedAccountSettingsV2Row(current, params);
}

export async function upsertPlainAccountSettingsV2(params: Readonly<{
  baseUrl: string;
  token: string;
  settings: unknown;
  expectedVersion?: number;
}>): Promise<number> {
  const current = await fetchAccountSettingsV2(params);
  if (current.content?.t === 'encrypted') {
    throw new Error('Cannot write plain account settings over encrypted account settings');
  }
  const expectedVersion = params.expectedVersion ?? current.version;
  const postRes = await fetchJson<unknown>(`${params.baseUrl}/v2/account/settings`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.token}`,
      'Content-Type': 'application/json',
      // The complete supplied settings object is preserved by this writer.
      ...buildAccountStoredContentCompatibilityHttpHeadersV1(
        CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION,
      ),
    },
    body: JSON.stringify({
      expectedVersion,
      content: { t: 'plain', v: params.settings },
    }),
    timeoutMs: 20_000,
  });

  if (postRes.status !== 200) {
    throw new Error(`Failed to update plain account settings (status=${postRes.status})`);
  }
  const parsed = AccountSettingsV2UpdateResponseSchema.safeParse(postRes.data);
  if (!parsed.success) {
    throw new Error('Failed to parse plain account settings update response');
  }
  if (!parsed.data.success) {
    if (parsed.data.error === 'invalid') {
      throw new Error(`Failed to update plain account settings due to invalid content (${parsed.data.reason})`);
    }
    if (parsed.data.error === 'profile-transfer-mismatch') {
      throw new Error(`Failed to update plain account settings due to profile transfer mismatch (current=${parsed.data.currentProfileTransferRevision})`);
    }
    throw new Error(
      `Failed to update plain account settings due to version mismatch (expected=${expectedVersion}, current=${parsed.data.currentVersion})`,
    );
  }
  return parsed.data.version;
}

export async function upsertEncryptedAccountSettingsV2(params: Readonly<{
  baseUrl: string;
  token: string;
  settings: unknown;
  expectedVersion?: number;
  writePolicy?: AdmittedAccountWritePolicy;
}> & EncryptedAccountSettingsMaterial): Promise<number> {
  const expectedVersion = params.expectedVersion ?? (await fetchAccountSettingsV2(params)).version;

  const postRes = await fetchJson<unknown>(`${params.baseUrl}/v2/account/settings`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.token}`,
      'Content-Type': 'application/json',
      // Encryption seals the complete supplied settings object without normalization.
      ...buildAccountStoredContentCompatibilityHttpHeadersV1(
        CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION,
      ),
    },
    body: JSON.stringify({
      expectedVersion,
      content: {
        t: 'encrypted',
        c: sealAccountScopedBlobCiphertext({
          writePolicy: params.writePolicy ?? admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
          kind: 'account_settings',
          material: resolveAccountSettingsMaterial(params),
          payload: params.settings,
          randomBytes: (length) => Uint8Array.from(randomBytes(length)),
        }),
      },
    }),
    timeoutMs: 20_000,
  });

  if (postRes.status !== 200) {
    throw new Error(`Failed to update encrypted account settings (status=${postRes.status})`);
  }
  const parsed = AccountSettingsV2UpdateResponseSchema.safeParse(postRes.data);
  if (!parsed.success) {
    throw new Error('Failed to parse encrypted account settings update response');
  }
  if (!parsed.data.success) {
    if (parsed.data.error === 'invalid') {
      throw new Error(
        `Failed to update encrypted account settings due to invalid content (${parsed.data.reason})`,
      );
    }
    if (parsed.data.error === 'profile-transfer-mismatch') {
      throw new Error(`Failed to update encrypted account settings due to profile transfer mismatch (current=${parsed.data.currentProfileTransferRevision})`);
    }
    throw new Error(
      `Failed to update encrypted account settings due to version mismatch (expected=${expectedVersion}, current=${parsed.data.currentVersion})`,
    );
  }
  return parsed.data.version;
}
