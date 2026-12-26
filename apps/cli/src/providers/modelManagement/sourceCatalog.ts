import type { ProviderBrokerSourceApplicationBindingV1 } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import type { DaemonProviderModelProjectionRowV1 } from '@happier-dev/protocol/rpc/providers';
import { isProviderSourceModelCatalogConfidenceUsable } from '@happier-dev/protocol/rpc/providers';
import type { ProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import type { TeamCredentialSourceBindingV1, TeamCredentialSourceMemberV1 } from '@happier-dev/protocol/teams';
import type { PickPoolAccount } from '@happier-dev/cli-common/connectedAccounts';
import { computeCanonicalDomainSeparatedDigest } from '@happier-dev/protocol/crypto/canonicalDigest';
import type { ProviderModelDescriptorV1, ProviderWireProtocol } from '@happier-dev/protocol';

/** Content identity is shared by Agent and source projections. Observation
 * times describe freshness, not a change to the source's usable model facts. */
export function createProviderSourceCatalogRevision(input: Readonly<{
  connectionSecurityFingerprint: string;
  endpointSetFingerprint: string;
  activationOccurrenceId: string;
  rows: readonly Readonly<{
    descriptor: ProviderModelDescriptorV1;
    catalog: Readonly<{ stale: boolean }>;
    compatibilityFingerprint: string | null;
    selectedProtocol: ProviderWireProtocol | null;
  }>[];
}>): string {
  return computeCanonicalDomainSeparatedDigest('happier.team-credential-provider-model-catalog.v1', [
    input.connectionSecurityFingerprint, input.endpointSetFingerprint,
    input.activationOccurrenceId,
    JSON.stringify(input.rows.map(row => ({ descriptor: row.descriptor,
      catalog: { stale: row.catalog.stale },
      compatibilityFingerprint: row.compatibilityFingerprint, selectedProtocol: row.selectedProtocol }))),
  ]);
}

/** Source membership precedes any Agent compatibility or recipient selection. */
export type ProviderSourceModelCatalog = Readonly<{
  application: ProviderBrokerSourceApplicationBindingV1;
  sourceRevision: string;
  borrowedEndpointUrl?: string;
  sourceMember?: Extract<TeamCredentialSourceMemberV1, { kind: 'connected_account' }>;
  rows: readonly (Omit<DaemonProviderModelProjectionRowV1, 'ref' | 'application' | 'nativeSource' | 'descriptor'> & Readonly<{
    descriptor: ProviderModelDescriptorV1;
    application: ProviderBrokerSourceApplicationBindingV1;
  }>)[];
}>;

export type ProviderSourceModelCatalogRequest = Readonly<{
  machineId: string;
  source: TeamCredentialSourceBindingV1;
  application?: ProviderBrokerSourceApplicationBindingV1;
  refreshPolicy?: 'current_only';
  acquireIfMissing?: true;
  forceRefresh?: true;
  pickPoolAccount?: PickPoolAccount;
  poolModel?: Readonly<{ modelId?: string; sourceRevision?: string }>;
}>;

export type ProviderSourceModelCatalogResult = Readonly<
  | { status: 'success'; catalogs: readonly ProviderSourceModelCatalog[] }
  | { status: 'error'; error: ProviderErrorV1 }
>;

export { isProviderSourceModelCatalogConfidenceUsable } from '@happier-dev/protocol/rpc/providers';

/** Source execution consumes current membership; unverified and stale rows are diagnostic only. */
export function projectCurrentProviderSourceModelCatalogs(catalogs: readonly ProviderSourceModelCatalog[]): Readonly<{
  status: 'success';
  catalogs: readonly (Omit<ProviderSourceModelCatalog, 'rows'> & Readonly<{
    rows: readonly (ProviderSourceModelCatalog['rows'][number] & Readonly<{ visibility: 'visible' }>)[];
  }>)[];
}> {
  return { status: 'success', catalogs: catalogs.flatMap(catalog => {
    const rows = catalog.rows.filter((row): row is typeof row & Readonly<{ visibility: 'visible' }> => isProviderSourceModelCatalogConfidenceUsable(row.confidence)
      && !row.catalog.stale && row.visibility === 'visible'
      && row.compatibility.result.status !== 'incompatible');
    return rows.length > 0 ? [{ ...catalog, rows }] : [];
  }) };
}
