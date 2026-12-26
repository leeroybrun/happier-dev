import { realpath } from 'node:fs/promises';

import type {
    ExternalSessionsAgentId,
    ExternalSessionsSource,
    PluginSourceCustodyV1,
} from '@happier-dev/protocol';
import { readExternalSessionCloudAccountSource } from '@happier-dev/protocol/sessions/external/sourceCatalog';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import type { ExternalSessionCloudReadScope } from './externalSessionCloudReadScope';
import { activateAgentRuntimeContributionOnDemand } from '@/agent/runtime/registry/activationDemand';
import { readRegistryCatalogHook } from '@/agent/catalog/runtimeEntry';
import type { AgentCatalogEntry } from '@/agent/catalog/types';
import { configuration } from '@/configuration';
import { resolveConnectedServicesMaterializationBaseDir } from '@/daemon/connectedServices/materialize/resolveConnectedServicesMaterializationBaseDir';
import { resolveRequesterSessionRuntimeDirectories } from '@/daemon/sessionEncryption/requesterSessionRuntimeDirectories';
import { resolveConnectedServiceMaterializedRootDir } from '@/daemon/connectedServices/materialize/resolveConnectedServiceMaterializedRootDir';
import { readExistingConnectedServiceStateSharingManifest } from '@/daemon/connectedServices/stateSharing/connectedServiceStateSharingManifest';
import type { RetainedExternalSessionNativeHome } from '@/session/external/agentExternalSessionsInvocation';
import { isCanonicalAbsolutePathInsideRoot } from '@/utils/path/expandHomeDirPath';
import { createAgentExternalSessionsExecutionSurface } from '@/agent/runtime/registry/agentExternalSessionsExecutionSurface';
import { readCurrentExternalSessionAgentIdentity } from '@/api/session/external/linking/qualifiedLinkIdentityRegistry';
import type { ExternalSessionFollowResource } from '@/api/session/external/leases/createExternalSessionFollowLeaseManager';
import { acquireAuthoritativePluginRuntimeRegistryLease } from '@/plugins/runtime/reload/runtimeLease';
import type {
    OccurrenceBoundExternalSessionCandidateLifecycle,
} from '@/plugins/runtime/lifecycle/contributions/targetAgents';
import {
    createExternalSessionSourceKeyOwnerFromAgentProjection,
    resolveExternalSessionSourceFromAgentProjection,
    type ResolvedExternalSessionSourceProjection,
} from '@/plugins/projection/registry/externalSessionSources';
import { resolveConfiguredExternalSessionSourceAtAdmission } from '@/session/external/configuredSourceMaterializer';
import type { AgentPluginAccountSettingsSource } from '@/plugins/runtime/agentPluginSettings';
import { readConfiguredExternalSessionSettings } from '@/session/external/configuredSourceSettings';
import {
    ExternalSessionFollowFailureError,
} from '@/session/external/externalSessionFollowFailure';
import type { ExternalSessionExecutionSurface } from '@/session/external/providerOps';
import type { ResolvedExecutablePluginRuntimeRegistry } from '@/plugins/runtime/resolveExecutablePluginRuntimeRegistry';
import type { PluginRuntimeOccurrenceId } from '@/plugins/runtime/runtimeSlots';
export {
    resolveExternalSessionSourceKeyOwner,
} from '@/session/external/resolveExternalSessionSourceKeyOwner';

async function resolveExternalSessionSurfaceOpsAfterDemand(
    agentId: ExternalSessionsAgentId,
    registry: ResolvedExecutablePluginRuntimeRegistry,
    connectedHttpPurpose?: Parameters<NonNullable<import('@/plugins/runtime/lifecycle/contributions/targetAgents').AgentRuntimeRegistrationLease['bindExternalSessionsHttpPurpose']>>[0],
    recordedNativeSource?: true,
    nativeHome?: RetainedExternalSessionNativeHome,
): Promise<ExternalSessionExecutionSurface> {
    const runtimeLease = registry.agentRuntimesByAgentId.get(agentId);
    const retirementSignal = runtimeLease?.retirementSignal;
    if (
        !runtimeLease?.externalSessions
        || !retirementSignal
        || !runtimeLease.isCurrent()
        || retirementSignal.aborted
    ) {
        throw new ExternalSessionFollowFailureError(
            'agent_unavailable',
            `Missing current external-session Agent operations for ${agentId}`,
        );
    }
    const sessions = connectedHttpPurpose
        ? runtimeLease.bindExternalSessionsHttpPurpose?.(connectedHttpPurpose)
        : nativeHome ? runtimeLease.bindExternalSessionsNativeHome?.(nativeHome) : runtimeLease.externalSessions;
    if (!sessions) throw new ExternalSessionFollowFailureError('agent_unavailable', `Missing connected External Session reader for ${agentId}`);
    return createAgentExternalSessionsExecutionSurface(sessions, false, recordedNativeSource);
}

export async function resolveExternalSessionSurfaceOps(agentId: ExternalSessionsAgentId): Promise<ExternalSessionExecutionSurface> {
    const runtimeRegistryLease = await acquireAuthoritativePluginRuntimeRegistryLease();
    try {
        await activateAgentRuntimeContributionOnDemand(runtimeRegistryLease.registry, agentId);
        return await resolveExternalSessionSurfaceOpsAfterDemand(agentId, runtimeRegistryLease.registry);
    } finally {
        await runtimeRegistryLease.release();
    }
}

/** Reopen the spawn owner's existing native store behind the authenticated retained row. */
async function resolveRetainedNativeHome(
    agentId: ExternalSessionsAgentId,
    entry: AgentCatalogEntry | null | undefined,
    materializationKey: string,
    scopeAccountId?: string,
): Promise<RetainedExternalSessionNativeHome | undefined> {
    const descriptor = await entry?.getConnectedServiceStateSharingDescriptor?.();
    const nativeHome = descriptor?.providerSupportStatus === 'supported' ? descriptor.nativeHome : undefined;
    if (!nativeHome) return undefined;
    try {
        const storeRoot = await realpath(resolveConnectedServicesMaterializationBaseDir(configuration.happyHomeDir));
        const baseDir = scopeAccountId ? resolveRequesterSessionRuntimeDirectories({
            activeServerDir: configuration.activeServerDir,
            connectedServicesMaterializationBaseDir: storeRoot,
            attribution: { accountId: scopeAccountId },
        }).connectedServicesMaterializationBaseDir : storeRoot;
        const root = await realpath(resolveConnectedServiceMaterializedRootDir({
            baseDir, agentId, materializationKey,
        }));
        if (!isCanonicalAbsolutePathInsideRoot(baseDir, root)) {
            throw new Error('Retained native store is outside the materialization directory');
        }
        if (await readExistingConnectedServiceStateSharingManifest(root)) {
            return { environmentKey: nativeHome.environmentKey, root };
        }
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (scopeAccountId) throw new Error('Session native store is unavailable');
    return undefined;
}

export async function resolveExternalSessionSourceSurface(
    agentId: ExternalSessionsAgentId,
    source: ExternalSessionsSource,
    options: Readonly<{
        activeServerDir?: string | null;
        cloudRead?: ExternalSessionCloudReadScope;
        recordedNativeSource?: true;
        retainedNativeMaterialization?: Readonly<{
            key: string;
            scopeAccountId?: string;
        }>;
        accountSettingsSource?: AgentPluginAccountSettingsSource;
    }> = {},
): Promise<
    | Readonly<{
        ok: true;
        source: ExternalSessionsSource;
        declaration: Extract<ResolvedExternalSessionSourceProjection, { ok: true }>['declaration'];
        configuredAgentSettings: Readonly<Record<string, unknown>> | undefined;
        providerOps: ExternalSessionExecutionSurface;
        currentAgent: NonNullable<ReturnType<typeof readCurrentExternalSessionAgentIdentity>>;
        /** Durable authority for persisted per-Agent host state. */
        agentSourceCustody: PluginSourceCustodyV1;
        /**
         * Host-synthesized Agent session-lifecycle controls for a resume-only
         * ACP source, absent for every plugin-contributed source. Deliberately
         * not part of `providerOps`: the External Sessions contribution owns
         * discovery and transcripts, never Agent session lifecycle.
         */
        candidateLifecycle: OccurrenceBoundExternalSessionCandidateLifecycle | null;
        sourceKeyOwner: NonNullable<ReturnType<typeof createExternalSessionSourceKeyOwnerFromAgentProjection>>;
    }>
    | Extract<ResolvedExternalSessionSourceProjection, { ok: false }>
> {
    const runtimeRegistryLease = await acquireAuthoritativePluginRuntimeRegistryLease();
    try {
        const projected = resolveExternalSessionSourceFromAgentProjection(
            runtimeRegistryLease.registry.contributes,
            agentId,
            source,
        );
        if (!projected.ok) return projected;
        // Connected-home admission consumes executable native-home facts from
        // this lease. Auxiliary-only Agents have no primary runtime catalog
        // entry; the source admission owner decides whether that source needs one.
        const catalogEntry = await readRegistryCatalogHook(runtimeRegistryLease.registry, agentId, entry => entry);
        if (!catalogEntry) {
            // Catalog acquisition cannot activate an auxiliary-only Agent.
            await activateAgentRuntimeContributionOnDemand(runtimeRegistryLease.registry, agentId);
        }
        // Raw machine calls go through the one host-owned connected-profile
        // materialization: the request receives the daemon's materialized home
        // and may not name a different one. Sources outside that family come
        // back unchanged.
        const materialized = await resolveConfiguredExternalSessionSourceAtAdmission({
            agents: runtimeRegistryLease.registry.contributes.agents,
            ...(options.activeServerDir ? { activeServerDir: options.activeServerDir } : {}),
            agentId,
            source: projected.source,
            catalogEntry,
        });
        if (!materialized.ok) return materialized;
        const currentAgent = readCurrentExternalSessionAgentIdentity(
            runtimeRegistryLease.registry.contributes.agentDefinitionsById.get(agentId),
        );
        const sourceKeyOwner = createExternalSessionSourceKeyOwnerFromAgentProjection(
            runtimeRegistryLease.registry.contributes,
            agentId,
            materialized.source,
        );
        if (!currentAgent || !sourceKeyOwner) {
            return { ok: false, code: 'agent_unavailable' };
        }
        const cloudSource = readExternalSessionCloudAccountSource(materialized.declaration, materialized.source);
        if (cloudSource && !options.cloudRead) {
            throw new PluginError({ code: 'plugin_connected_account_binding_out_of_scope' });
        }
        const httpPurpose = cloudSource && options.cloudRead
            ? { purpose: cloudSource.purpose, materialization: cloudSource.materialization,
                owner: await options.cloudRead.select({ consumer: currentAgent.identity, purpose: cloudSource.purpose, account: cloudSource.ref }) }
            : undefined;
        let providerOps: ExternalSessionExecutionSurface;
        try {
            const nativeHome = !cloudSource && options.retainedNativeMaterialization
                && runtimeRegistryLease.registry.agentRuntimesByAgentId.get(agentId)?.bindExternalSessionsNativeHome
                ? await resolveRetainedNativeHome(
                    agentId, catalogEntry, options.retainedNativeMaterialization.key, options.retainedNativeMaterialization.scopeAccountId,
                )
                : undefined;
            providerOps = await resolveExternalSessionSurfaceOpsAfterDemand(
                agentId,
                runtimeRegistryLease.registry,
                httpPurpose,
                options.recordedNativeSource,
                nativeHome,
            );
        } catch {
            return { ok: false, code: 'agent_unavailable' };
        }
        const runtimeLease = runtimeRegistryLease.registry.agentRuntimesByAgentId.get(agentId);
        if (!runtimeLease?.sourceCustody || !runtimeLease.isCurrent()) {
            return { ok: false, code: 'agent_unavailable' };
        }
        const agent = runtimeRegistryLease.registry.contributes.agentDefinitionsById.get(agentId);
        const configuredSettings = !cloudSource && agent ? await readConfiguredExternalSessionSettings({
            agents: [agent], registry: runtimeRegistryLease.registry, signal: runtimeLease.retirementSignal,
            ...(options.accountSettingsSource ? { source: options.accountSettingsSource } : {}),
        }) : undefined;
        return Object.freeze({
            ok: true,
            source: materialized.source,
            declaration: materialized.declaration,
            configuredAgentSettings: configuredSettings?.get(agentId),
            providerOps: Object.freeze({ ...providerOps, contentSearch: materialized.declaration.contentSearch === true }),
            currentAgent,
            agentSourceCustody: runtimeLease.sourceCustody,
            candidateLifecycle:
                runtimeLease.externalSessionCandidateLifecycle ?? null,
            sourceKeyOwner,
        });
    } finally {
        await runtimeRegistryLease.release();
    }
}

export async function resolveOccurrenceBoundExternalSessionFollowSurface(
    agentId: ExternalSessionsAgentId,
    linkGeneration: string,
): Promise<Readonly<{
    providerOps: ExternalSessionExecutionSurface;
    resource: ExternalSessionFollowResource;
    sourceCustody: PluginSourceCustodyV1;
    occurrenceId: PluginRuntimeOccurrenceId;
}>> {
    const runtimeRegistryLease = await acquireAuthoritativePluginRuntimeRegistryLease();
    try {
        await activateAgentRuntimeContributionOnDemand(runtimeRegistryLease.registry, agentId);
        const runtimeLease = runtimeRegistryLease.registry.agentRuntimesByAgentId.get(agentId);
        const retirementSignal = runtimeLease?.retirementSignal;
        if (!runtimeLease || !retirementSignal || !runtimeLease.isCurrent() || retirementSignal.aborted) {
            throw new ExternalSessionFollowFailureError(
                'agent_unavailable',
                `Missing current external-session Agent occurrence for ${agentId}`,
            );
        }
        const agentIdentity = readCurrentExternalSessionAgentIdentity(
            runtimeRegistryLease.registry.contributes.agentDefinitionsById.get(agentId),
        );
        const sourceCustody = agentIdentity
            ? runtimeRegistryLease.registry.readPluginSourceCustody?.(agentIdentity.identity.pluginId) ?? null
            : null;
        const occurrenceId = agentIdentity
            ? runtimeRegistryLease.registry.readPluginOccurrenceId?.(agentIdentity.identity.pluginId) ?? null
            : null;
        if (!sourceCustody || !occurrenceId) {
            throw new ExternalSessionFollowFailureError(
                'agent_unavailable',
                `Missing current external-session Agent source custody for ${agentId}`,
            );
        }
        const providerOps = await resolveExternalSessionSurfaceOpsAfterDemand(
            agentId,
            runtimeRegistryLease.registry,
        );
        if (!runtimeLease.isCurrent() || retirementSignal.aborted) {
            throw new ExternalSessionFollowFailureError(
                'source_changed',
                `External-session Agent occurrence retired while resolving ${agentId}`,
            );
        }
        return {
            providerOps,
            sourceCustody,
            occurrenceId,
            resource: {
                linkGeneration,
                occurrenceId,
                retirementSignal,
            },
        };
    } finally {
        await runtimeRegistryLease.release();
    }
}
