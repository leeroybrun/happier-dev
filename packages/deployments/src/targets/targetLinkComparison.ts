import { createActionExecuteFailureError, type ActionExecuteFailure, type ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { DeploymentTargetLinkProviderContentV1Schema, type DeploymentTargetLinkProviderContentV1, type DeploymentTargetPreparationBaseV1 } from '@happier-dev/protocol/plugins/contributions/deploymentTargetRolesV1';
import { readProjectSourceRepositoryIdentityV1, type ProjectSourceV1, type ProjectSourcesReadOutputV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import type { PluginPortableReleaseManifestV1 } from '@happier-dev/protocol/plugins/availability';
import type { DeploymentTargetV1 } from '@happier-dev/deployments/contracts/v1';
import { readPluginActionCredentialPurposeV1 } from './deploymentTargetCatalog.js';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { type DeploymentTargetCheckInputV1, type DeploymentTargetCheckResultV1, type DeploymentEnvironmentGetResultV1, type DeploymentTargetLinkAlreadyLinkedResultV1, type DeploymentTargetLinkProviderIntentInputV1, type DeploymentTargetLinkHeaderV1, type DeploymentTargetLinksListInputV1, type DeploymentTargetLinksListResultV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { readDeploymentTargetLinkArtifactV1 } from '@happier-dev/protocol/deployments/deploymentTargetLinkContentV1';
import { hasDeploymentArtifactContentV1, type DeploymentArtifactDocumentV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import type { DeploymentNativeComposeOriginV1 } from '@happier-dev/deployments/contracts/v1';

/** A Create review asks Inspect about the source choice before it has provider resource coordinates. */
export function buildDeploymentTargetDraftInspectInputV1(
    input: Pick<DeploymentTargetPreparationBaseV1, 'serverId' | 'credentialRef' | 'credentialPrincipal' | 'sourceMethod'>
        & Readonly<{ providerEnvironment?: unknown }>,
    purpose: DeploymentTargetPreparationBaseV1['credentialPrincipal']['purpose'],
) {
    return { v: 1 as const, serverId: input.serverId, credentialRef: input.credentialRef,
        credentialPrincipal: { ...input.credentialPrincipal, purpose },
        ...(input.providerEnvironment !== undefined ? { providerEnvironment: input.providerEnvironment } : {}),
        ...(input.sourceMethod ? { sourceMethod: input.sourceMethod } : {}),
    };
}

type TargetLinkSelection = NonNullable<DeploymentTargetLinksListInputV1['selection']>;
type TargetLinkWithContent = DeploymentTargetLinkHeaderV1 & { contentArtifactId: string };
type TargetLinkReads = Readonly<{
    list(selection: TargetLinkSelection, cursor?: string): Promise<DeploymentTargetLinksListResultV1>;
    artifact(link: TargetLinkWithContent): Promise<DeploymentArtifactDocumentV1 | null>;
    artifacts?(links: readonly TargetLinkWithContent[]): Promise<readonly PromiseSettledResult<DeploymentArtifactDocumentV1 | null>[]>;
}>;

async function readTargetLinkArtifacts(
    links: readonly DeploymentTargetLinkHeaderV1[],
    reads: Pick<TargetLinkReads, 'artifact' | 'artifacts'>,
): Promise<readonly PromiseSettledResult<DeploymentArtifactDocumentV1 | null>[]> {
    if (links.length === 0) return [];
    if (!reads.artifacts) return Promise.allSettled(links.map(link => hasDeploymentArtifactContentV1(link) ? reads.artifact(link) : Promise.resolve(null)));
    const uniqueLinks: TargetLinkWithContent[] = [];
    const seen = new Set<string>();
    for (const link of links) {
        if (!hasDeploymentArtifactContentV1(link) || seen.has(link.contentArtifactId)) continue;
        seen.add(link.contentArtifactId);
        uniqueLinks.push(link);
    }
    const outcomes = uniqueLinks.length ? await reads.artifacts(uniqueLinks) : [];
    if (uniqueLinks.length === links.length) return outcomes;
    const byId = new Map(uniqueLinks.map((link, index) => [link.contentArtifactId, outcomes[index]!]));
    return links.map(link => hasDeploymentArtifactContentV1(link) ? byId.get(link.contentArtifactId)! : { status: 'fulfilled', value: null });
}

async function* readableTargetLinks(selection: TargetLinkSelection, reads: Pick<TargetLinkReads, 'list'>) {
    let cursor: string | undefined;
    do {
        const page = await reads.list(selection, cursor);
        if (!page.ok || page.coverage !== 'complete') {
            const code = page.ok ? 'deployment_content_unavailable' : page.error;
            throw createActionExecuteFailureError({ ok: false, errorCode: code, error: code, ...(page.ok ? {} : { details: page }) });
        }
        yield page.items;
        cursor = page.nextCursor ?? undefined;
    } while (cursor);
}

type ProviderLinkCandidate = Pick<DeploymentTargetLinkProviderIntentInputV1, 'serverId' | 'source' | 'targetKind'>
    & Partial<Pick<DeploymentTargetLinkProviderIntentInputV1, 'environmentId' | 'replacesLinkId'>>
    & Readonly<{ provider: Pick<DeploymentTargetLinkProviderIntentInputV1['provider'], 'providerIdentity'> }>;

/** Check and admitted Link compare private provider tuples through their host's Artifact reader. */
export async function findExistingDeploymentTargetLinkV1(input: ProviderLinkCandidate, reads: TargetLinkReads | (
    Pick<TargetLinkReads, 'list'> & Readonly<{
        providerIdentities(links: readonly DeploymentTargetLinkHeaderV1[]): Promise<readonly DeploymentTargetLinkProviderContentV1['providerIdentity'][]>;
    }>
)): Promise<DeploymentTargetLinkAlreadyLinkedResultV1 | undefined> {
    for await (const items of readableTargetLinks({ source: input.source, targetKind: input.targetKind }, reads)) {
        const candidates = items.filter(({ environment, targetLink }) =>
            !(environment.id === input.environmentId && targetLink.id === input.replacesLinkId));
        const links = candidates.map(({ targetLink }) => targetLink);
        const batch = 'providerIdentities' in reads
            ? { identities: await reads.providerIdentities(links) } as const
            : { artifacts: await readTargetLinkArtifacts(links, reads) } as const;
        for (let index = 0; index < candidates.length; index++) {
            const { environment, targetLink } = candidates[index]!;
            let identity: DeploymentTargetLinkProviderContentV1['providerIdentity'];
            if ('identities' in batch) {
                identity = batch.identities[index]!;
            } else {
                const outcome = batch.artifacts[index]!;
                if (outcome.status === 'rejected') throw outcome.reason;
                const opened = readDeploymentTargetLinkArtifactV1(targetLink, outcome.value);
                if (!opened.ok || !opened.content.providerIdentity) {
                    const code = opened.ok ? 'deployment_content_unavailable' : opened.error;
                    throw createActionExecuteFailureError({ ok: false, errorCode: code, error: code });
                }
                identity = opened.content.providerIdentity;
            }
            if (sameStrictJsonValue(identity, input.provider.providerIdentity)) return {
                ok: false, error: 'provider_scope_already_linked', targetLinkId: targetLink.id,
                environment: { serverId: input.serverId, projectSourceId: environment.projectSourceId, environmentId: environment.id },
            };
        }
    }
}

/** Native adoption identifies the protected physical project and its installed runtime member. */
export async function findExistingNativeComposeTargetLinkV1(input: Readonly<{
    machineId: string; origin: DeploymentNativeComposeOriginV1;
}>, reads: TargetLinkReads): Promise<Extract<DeploymentTargetLinksListResultV1, { ok: true }>['items'][number] | undefined> {
    for await (const items of readableTargetLinks({ source: { kind: 'host', id: 'own-server' }, targetKind: 'ownServer' }, reads)) {
        const candidates = items.filter(({ environment, targetLink }) =>
            environment.runtimeTargetLinkId === targetLink.id
            && targetLink.members.some(member => member.machineId === input.machineId && member.state === 'active'
                && member.installationId === input.origin.capture?.installationId));
        const outcomes = await readTargetLinkArtifacts(candidates.map(({ targetLink }) => targetLink), reads);
        for (let index = 0; index < candidates.length; index++) {
            const item = candidates[index]!;
            const outcome = outcomes[index]!;
            if (outcome.status === 'rejected') throw outcome.reason;
            const opened = readDeploymentTargetLinkArtifactV1(item.targetLink, outcome.value);
            if (!opened.ok) throw createActionExecuteFailureError({ ok: false, errorCode: opened.error, error: opened.error });
            const origin = opened.content.nativeOrigin;
            if (origin?.projectName === input.origin.projectName && origin.dockerEndpoint === input.origin.dockerEndpoint) return item;
        }
    }
}


export function readDeploymentTargetInspectionV1(output: unknown):
    Exclude<DeploymentTargetCheckResultV1, { kind: 'alreadyLinked' }> | ActionExecuteFailure {
    const parsed = DeploymentTargetLinkProviderContentV1Schema.safeParse(output);
    if (!parsed.success) return { ok: false, errorCode: 'provider_response_invalid', error: 'provider_response_invalid' };
    const provider = parsed.data;
    const access = provider.repositoryAccess;
    return access?.status === 'needsGitAccess'
        ? { kind: 'needsGitAccess', provider, grantUrl: access.grantUrl ?? null }
        : { kind: 'ready', provider };
}

type MachineTargetCheck = Extract<DeploymentTargetCheckInputV1, { credentialRef: unknown }>;

/** The same Account Action produces provider readiness and the exact saved association for every caller. */
export async function checkDeploymentTargetV1(input: MachineTargetCheck, host: Readonly<{
    accountId: string;
    assertCurrent(): void | Promise<void>;
    readSource(): Promise<ProjectSourcesReadOutputV1 | ActionExecuteFailure>;
    readEnvironment(environmentId: string): Promise<DeploymentEnvironmentGetResultV1 | ActionExecuteFailure>;
    readTarget(): Promise<Readonly<{ target: DeploymentTargetV1 | undefined | null;
        manifests: readonly Readonly<{ manifest: PluginPortableReleaseManifestV1 }>[] }>>;
    inspect(action: Readonly<{ pluginId: string; localId: string }>, input: unknown, machineId?: string): Promise<ActionExecuteResult>;
    list(owner: ProjectSourceV1['owner'], selection: TargetLinkSelection, cursor?: string): Promise<DeploymentTargetLinksListResultV1>;
    artifact: TargetLinkReads['artifact'];
    artifacts?: TargetLinkReads['artifacts'];
}>): Promise<DeploymentTargetCheckResultV1 | ActionExecuteFailure> {
    const failure = (errorCode: string): ActionExecuteFailure => ({ ok: false, errorCode, error: errorCode });
    await host.assertCurrent();
    const [sourceOutcome, environmentOutcome, targetOutcome] = await Promise.allSettled([
        host.readSource(),
        input.environmentId === undefined ? Promise.resolve(undefined) : host.readEnvironment(input.environmentId),
        host.readTarget(),
    ]);
    if (sourceOutcome.status === 'rejected') throw sourceOutcome.reason;
    const source = sourceOutcome.value;
    if (!source.ok) return failure('deployment_content_unavailable');
    if (environmentOutcome.status === 'rejected') throw environmentOutcome.reason;
    const environment = environmentOutcome.value;
    if (environment && !environment.ok) return 'errorCode' in environment ? environment : failure(environment.error);
    if (environment && environment.environment.projectSourceId !== source.source.id) return failure('deployment_unavailable');
    if (targetOutcome.status === 'rejected') throw targetOutcome.reason;
    const { target, manifests } = targetOutcome.value;
    if (target?.role !== 'runtime' || target.source.kind !== 'plugin') return failure('target_unavailable');
    const inspect = target.actions.inspect;
    const action = inspect?.kind === 'plugin' ? parseQualifiedPluginActionId(inspect.actionId) : null;
    const manifest = action && manifests.find(item => item.manifest.id === action.pluginId)?.manifest;
    const credential = action && manifest ? readPluginActionCredentialPurposeV1(manifest, action.localId) : null;
    if (!action || !credential) return failure('target_unavailable');
    const purpose = { consumer: action, purpose: credential.purpose };
    let inspectCredentialRef: MachineTargetCheck['credentialRef'] = input.credentialRef;
    let credentialPrincipal: DeploymentTargetLinkProviderContentV1['credentialPrincipal'];
    if ('selection' in input.credentialRef) {
        if (input.credentialRef.selection.deliveryMode === 'direct') {
            if (!sameStrictJsonValue(credential.service, input.credentialRef.selection.disclosedMember.service)) return failure('target_mismatch');
            inspectCredentialRef = input.credentialRef.selection.disclosedMember;
        } else if (input.credentialRef.selection.deliveryMode !== 'brokered') {
            return failure('deployment_target_role_unavailable');
        }
        credentialPrincipal = {
            kind: 'team',
            teamId: input.credentialRef.teamId,
            purpose,
            selection: input.credentialRef.selection,
        };
    } else {
        if (!sameStrictJsonValue(credential.service, input.credentialRef.service)) return failure('target_mismatch');
        credentialPrincipal = {
            kind: 'account',
            accountId: host.accountId,
            purpose,
            target: { kind: 'account', account: input.credentialRef },
        };
    }
    const repositoryIdentity = readProjectSourceRepositoryIdentityV1(source.source.repository);
    const { repository: _repository, environmentId: _environmentId, expectedRevision: _expectedRevision, ...fields } = input.fields;
    const inspected = await host.inspect(action, { ...fields, v: 1, serverId: input.serverId,
        ...(repositoryIdentity ? { repository: repositoryIdentity } : {}),
        ...(environment ? { environmentId: environment.environment.id, expectedRevision: environment.environment.revision } : {}),
        credentialRef: inspectCredentialRef, credentialPrincipal,
    }, environment?.environment.controllerMachineId ?? input.controllerMachineId);
    await host.assertCurrent();
    if (!inspected.ok) return inspected;
    const inspection = readDeploymentTargetInspectionV1(inspected.result);
    if (!('kind' in inspection) || inspection.kind !== 'ready') return inspection;
    const { provider } = inspection;
    const association = await findExistingDeploymentTargetLinkV1({ serverId: input.serverId,
        ...(input.environmentId === undefined ? {} : { environmentId: input.environmentId }),
        source: target.source, targetKind: target.targetKind, provider,
    }, { list: (selection, cursor) => host.list(source.source.owner, selection, cursor),
        artifact: host.artifact, ...(host.artifacts ? { artifacts: host.artifacts } : {}) });
    await host.assertCurrent();
    return association ? { kind: 'alreadyLinked', association } : inspection;
}
