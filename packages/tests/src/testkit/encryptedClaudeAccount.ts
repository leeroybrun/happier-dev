import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contributionIdentity';
import { ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1, AccountEncryptionCurrentnessResponseSchema } from '@happier-dev/protocol/account/encryptionMode';
import { projectQualifiedConnectedAccountCredentialPlaintextV1 } from '@happier-dev/protocol/connect/legacyConnectedServiceCompatibility';
import { sealQualifiedConnectedAccountContentEnvelope } from '@happier-dev/protocol/connect/qualifiedConnectedAccountContentEnvelope';
import { QualifiedConnectedAccountCredentialMutationV4Schema } from '@happier-dev/protocol/connect/qualifiedConnectedAccountCredentialMutationV4';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { PluginManifestV2LoadSchema } from '@happier-dev/protocol/plugins/manifest';
import { projectBundledPluginUiDeclaration } from '../../../../apps/cli/scripts/build-owned/bundledPlugins/uiDeclarations.mjs';
import { readIndexedBundledDeclarationManifest } from '../../../../apps/cli/src/plugins/projection/registry/builtIn/declarationAssetFormat.mjs';
import { resolveCliAccountScopedCryptoMaterial } from '../../../../apps/cli/src/auth/accountScopedCryptoMaterial';
import { fetchJson } from './http';
import { repoRootDir } from './paths';
import type { ProjectDaemonFixture } from './daemon/projectDaemon';

export const CLAUDE_ACCOUNT_SERVICE = { pluginId: 'happier.agent.claude', localId: 'anthropic' };
type Person = Awaited<ReturnType<ProjectDaemonFixture['createAccount']>>;

export async function readClaudeSignInDeclaration() {
  // The App ships Claude's declaration, which says what of a sign-in may be lent. This test App has no packaged plugins.
  const manifest = PluginManifestV2LoadSchema.parse(readIndexedBundledDeclarationManifest(
    join(repoRootDir(), 'apps/cli/assets/bundled-plugin-manifests/claude.json')));
  return projectBundledPluginUiDeclaration({
    packageName: '@happier-dev/plugins-claude', packageVersion: manifest.version, manifest, artifactGraphs: [] });
}

/** The encrypted guest connects an AI account of their own. */
export async function connectEncryptedClaudeAccount(baseUrl: string, person: Person, key = `sk-ant-synthetic-${randomUUID()}`) {
  const headers = { Authorization: `Bearer ${person.credentials.token}` };
  const { accountScopedWriteV2At } = AccountEncryptionCurrentnessResponseSchema.parse((await fetchJson<unknown>(
    new URL(ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1, baseUrl).href, { headers })).data);
  const ref = { service: CLAUDE_ACCOUNT_SERVICE, accountId: randomUUID() };
  const metadata = { displayName: 'Own Anthropic key', providerIdentity: { accountId: ref.accountId } };
  const material = resolveCliAccountScopedCryptoMaterial(person.credentials);
  if (!material) throw new Error('An encrypted Account seals its accounts');
  const content = sealQualifiedConnectedAccountContentEnvelope({ kind: 'credential', accountMode: 'e2ee', material,
    writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: accountScopedWriteV2At ?? null }), randomBytes,
    payload: projectQualifiedConnectedAccountCredentialPlaintextV1({ ref, authenticationModeId: 'api-key',
      payload: { v: 1, values: { token: key } }, metadata, now: Date.now() }) });
  const saved = await fetchJson<unknown>(`${baseUrl}/v4/connect/qualified/credential`, { method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(QualifiedConnectedAccountCredentialMutationV4Schema.parse({
      ref, authenticationModeId: 'api-key', content, metadata, expectedCredentialRevision: null })) });
  if (saved.status !== 200) throw new Error(`The synthetic AI account was refused (HTTP ${saved.status})`);
  return { v: 2 as const, bindingsByServiceId: { [buildQualifiedPluginContributionKey(CLAUDE_ACCOUNT_SERVICE)]:
    { source: 'connected' as const, selection: 'profile' as const, profileId: ref.accountId } } };
}
