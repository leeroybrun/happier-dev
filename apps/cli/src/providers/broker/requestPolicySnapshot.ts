import type { ProviderBrokerModelRouteGrantPayloadV1, ProviderBrokerRequestPolicyProjectionV1 } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import type { TeamCredentialResourceSummaryV1 } from '@happier-dev/protocol/teams';
import type { ProviderSourceModelCatalogRequest, ProviderSourceModelCatalogResult } from '@/providers/modelManagement/sourceCatalog';
import { resolveTeamCredentialBrokerSourceCatalogObservation } from './resourceTestCandidate';
import { teamCredentialBrokerResourceAcceptsMachine } from './teamCredentialBrokerSourceOwner';
import { preserveBrokerSourceHealthFailure } from './sourceFailure';
import { pickSharedPoolAccount, type TeamCredentialShareAdmission } from './teamCredentialShareAdmission';

/** The custodian reads its own catalog; Home independently admits the recipient. */
export async function resolveTeamCredentialBrokerRequestPolicy(input: Readonly<{
  machineId: string;
  authority: ProviderBrokerModelRouteGrantPayloadV1;
  signal: AbortSignal;
  authorizedResource?: ProviderBrokerRequestPolicyProjectionV1;
  poolRetry?: Readonly<{ modelId: string; refusedMemberKeys?: ReadonlySet<string> }>;
  shareAdmission: Pick<TeamCredentialShareAdmission, 'admit'>;
  readResource(resourceId: string, signal: AbortSignal): Promise<TeamCredentialResourceSummaryV1 | null>;
  readSourceModelCatalogs(request: ProviderSourceModelCatalogRequest, signal?: AbortSignal): Promise<ProviderSourceModelCatalogResult>;
}>) {
  let observation = input.authorizedResource;
  if (!observation) {
    const resource = await input.readResource(input.authority.resourceId, input.signal);
    if (!teamCredentialBrokerResourceAcceptsMachine(resource, input.machineId) || resource.teamId !== input.authority.teamId) return null;
    observation = { resourceRevision: resource.revision, source: resource.source, policy: resource.requestPolicy };
  }
  const share = await input.shareAdmission.admit({ teamId: input.authority.teamId, resourceId: input.authority.resourceId,
    source: observation.source, route: 'brokered' });
  const read = await resolveTeamCredentialBrokerSourceCatalogObservation({
    machineId: input.machineId, teamId: input.authority.teamId, resourceId: input.authority.resourceId,
    expectedResourceRevision: observation.resourceRevision, source: observation.source,
    application: input.authority.application,
    refreshPolicy: observation.source.kind === 'connected_pool' ? undefined : 'current_only',
    acquireIfMissing: observation.source.kind === 'connected_pool' ? true : undefined,
    readSourceModelCatalogs: input.readSourceModelCatalogs, signal: input.signal,
    pickPoolAccount: pickSharedPoolAccount(share, input.poolRetry
      ? { ...input.poolRetry, ownedOnly: true, reportQuotaExhaustion: true,
        recoverIdleQuota: input.poolRetry.refusedMemberKeys ? undefined : true }
      : { sourceRevision: input.authority.sourceRevision, reportQuotaExhaustion: true, recoverIdleQuota: true }),
    poolModel: input.poolRetry ? { modelId: input.poolRetry.modelId } : { sourceRevision: input.authority.sourceRevision },
  }).catch(preserveBrokerSourceHealthFailure);
  if (!read) return null;
  const { resolver: catalog, sourceCatalog } = read;
  return {
    ...observation, share, sourceRevision: catalog.sourceRevision, application: input.authority.application,
    ...(sourceCatalog.borrowedEndpointUrl ? { borrowedEndpointUrl: sourceCatalog.borrowedEndpointUrl } : {}),
    ...(observation.source.kind !== 'provider_connection' ? { sourceCatalog } : {}),
    modelCatalog: { models: catalog.rows.map(row => ({ id: row.descriptor.id,
      ...(row.descriptor.name === undefined ? {} : { name: row.descriptor.name }) })),
      resolveModel: catalog.resolveModel },
  };
}
