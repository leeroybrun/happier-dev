import { hasDeploymentArtifactContentV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import { PROJECT_SOURCE_MOVE_TO_TEAM_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { withoutClientActionInput } from '@happier-dev/protocol/actions/clientDispatchV1';
import type { ActionExecutorContext, ActionExecutorDeps, HostReviewedChildrenPlanV1 } from '@happier-dev/protocol/actions/executor/types';
import { parseActionExecuteFailure, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readActionFailureEnvelope } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import { ProjectSourcesMoveToTeamInputV1Schema, type ProjectSourcesFailureV1,
    type ProjectSourcesMoveToTeamInputV1, type ProjectSourcesReadOutputV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { DEPLOYMENT_DOMAIN_LIST_ACTION_ID_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { DeploymentDomainListResultV1Schema, DeploymentEnvironmentGetResultV1Schema, DeploymentEnvironmentListResultV1Schema,
    decodeDeploymentReceiptHistoryPageV1, deploymentInProgressStates,
    type DeploymentEnvironmentHeaderV1, type DeploymentTargetLinkHeaderV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import type { ProjectDeploymentDefaultsOutputV1 } from '@happier-dev/protocol/projects/projectDeploymentDefaultsV1';
import { evaluateApiTokenGrantV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import type { AccountApiTokenSummaryV1 } from '@happier-dev/protocol/auth/accountApiTokens';
import { WorkflowTriggerListResultV1Schema, type WorkflowTriggerSetV1 } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';
import { MachineAccessGrantsListResultV1Schema } from '@happier-dev/protocol/machines/machineAccessV1';
import { readDeploymentEnvironmentArtifactV1, type DeploymentArtifactDocumentV1 } from '../artifacts/deploymentArtifacts.js';

export type ProjectSourceTeamMoveAccountV1 = Readonly<{
    accountId: string;
    credentialAuthorityKind: string;
    invocationSignal?: AbortSignal;
    assertCurrent(context: ActionExecutorContext): void | Promise<void>;
}>;
export type ProjectSourceTeamMoveReadPortsV1 = Required<Pick<ActionExecutorDeps,
    'deploymentAction' | 'workflowAction' | 'machineAccessAction' | 'projectSourcesRead'>> & Readonly<{
    isSameHome(left: string, right: string): boolean;
    readDefaults(sourceId: string, context: ActionExecutorContext): Promise<ProjectDeploymentDefaultsOutputV1 | ActionExecuteFailure>;
    readArtifactContents(ids: readonly string[], context: ActionExecutorContext): Promise<readonly PromiseSettledResult<DeploymentArtifactDocumentV1 | null>[]>;
    readApiTokens(environmentIds: readonly string[], context: ActionExecutorContext): Promise<readonly AccountApiTokenSummaryV1[] | ActionExecuteFailure>;
}>;
export const moveFailure = (errorCode: string): ActionExecuteFailure => ({ ok: false, errorCode, error: errorCode });
export class ProjectSourceTeamMoveReadFailure extends Error {
    constructor(readonly result: ActionExecuteFailure | ProjectSourcesFailureV1) { super('project_source_move_read_failed'); }
}

type MachineRole = DeploymentTargetLinkHeaderV1['role'] | 'build' | 'controller' | 'edge' | 'telemetry' | 'backup' | 'cleanup';
const refuse: (code: string) => never = (code) => { throw new ProjectSourceTeamMoveReadFailure(moveFailure(code)); };
const isArray: (value: unknown) => value is readonly unknown[] = Array.isArray;

/** The Source owner (personal Account) or an admin of the already-owning target Team may run/re-run Move. */
export function canAdmitProjectSourceTeamMoveV1(
    read: Extract<ProjectSourcesReadOutputV1, { ok: true }>,
    accountId: string,
    teamId: string,
): boolean {
    if (!read.canManage) return false;
    const owner = read.source.owner;
    if (owner?.kind === 'account') return owner.accountId === accountId;
    if (owner?.kind === 'team') return owner.teamId === teamId && read.canManageOwner === true;
    return false;
}

/** The API-token owner discloses summaries; this owner selects the personal deployment credentials that still need Team reissue. */
export function selectProjectSourceTeamMoveApiTokensV1(tokens: readonly AccountApiTokenSummaryV1[], environmentIds: readonly string[]) {
    return tokens.filter(token => !token.hasUnattendedTeamAccess && environmentIds.some(environmentId =>
        evaluateApiTokenGrantV1({ grant: token.grant, actionId: 'deployments.deploy', environmentId }).ok));
}

/** One demanded, Source-scoped inventory for this Action invocation and its review. */
export async function readProjectSourceTeamMoveInventoryV1(account: ProjectSourceTeamMoveAccountV1, raw: unknown,
    context: ActionExecutorContext, ports: ProjectSourceTeamMoveReadPortsV1) {
    return readProjectSourceTeamMoveInventory(account, ProjectSourcesMoveToTeamInputV1Schema.parse(raw), context, ports);
}

async function readProjectSourceTeamMoveInventory(account: ProjectSourceTeamMoveAccountV1, input: ProjectSourcesMoveToTeamInputV1,
    context: ActionExecutorContext, ports: ProjectSourceTeamMoveReadPortsV1) {
    await account.assertCurrent(context);
    context.signal?.throwIfAborted();
    if (account.credentialAuthorityKind !== 'account' && account.credentialAuthorityKind !== 'terminal') refuse('action_forbidden');
    const read = await ports.projectSourcesRead({ serverId: input.serverId, sourceId: input.sourceId }, context);
    if (!read.ok) throw new ProjectSourceTeamMoveReadFailure(read);
    const source = read.source;
    if (!canAdmitProjectSourceTeamMoveV1(read, account.accountId, input.teamId)) {
        throw new ProjectSourceTeamMoveReadFailure({ ok: false, error: 'source_access_denied' });
    }
    if (source.revision !== input.expectedRevision) throw new ProjectSourceTeamMoveReadFailure({ ok: false, error: 'source_conflict', current: source });
    const headers: DeploymentEnvironmentHeaderV1[] = [];
    let cursor: string | undefined;
    do {
        const response = await ports.deploymentAction('deployments.environments.list', {
            serverId: input.serverId, projectSourceId: source.id, includeDeleted: true, ...(cursor ? { cursor } : {}),
        }, context);
        const failure = readActionFailureEnvelope(response);
        if (failure) throw new ProjectSourceTeamMoveReadFailure(failure);
        const page = DeploymentEnvironmentListResultV1Schema.parse(response);
        if (!page.ok) refuse(page.error);
        if (page.coverage === 'partial') refuse('deployment_content_unavailable');
        headers.push(...page.items);
        cursor = page.nextCursor ?? undefined;
    } while (cursor);
    const activeReceiptStates = new Set(deploymentInProgressStates());
    const [environmentsSettled, defaultsSettled] = await Promise.allSettled([
        Promise.all(headers.map(async header => {
            const address = { serverId: input.serverId, environmentId: header.id };
            const [detailSettled, firstReceiptSettled, domainsSettled] = await Promise.allSettled([
                ports.deploymentAction('deployments.environments.get', { serverId: input.serverId,
                    environmentId: header.id, includeRetainedTargetLinkCleanup: true }, context),
                ports.deploymentAction('deployments.receipts.list', address, context),
                readSourceMoveDomainArtifacts(ports, address, context),
            ]);
            if (detailSettled.status === 'rejected') throw detailSettled.reason;
            const response = detailSettled.value;
            const failure = readActionFailureEnvelope(response);
            if (failure) throw new ProjectSourceTeamMoveReadFailure(failure);
            const detail = DeploymentEnvironmentGetResultV1Schema.parse(response);
            if (!detail.ok) return refuse(detail.error);
            const cleanupCompleteIds = detail.retainedTargetLinkCleanupCompleteIds;
            if (!cleanupCompleteIds) return refuse('deployment_content_unavailable');
            if (detail.environment.id !== header.id || detail.environment.projectSourceId !== source.id
                || !ports.isSameHome(detail.environment.serverId, input.serverId)) return refuse('deployment_invalid');
            if (firstReceiptSettled.status === 'rejected') throw firstReceiptSettled.reason;
            const cleanupCompleteLinkIds = new Set(cleanupCompleteIds);
            const receipts = [];
            let receiptResponse = firstReceiptSettled.value;
            let receiptCursor: string | undefined;
            for (;;) {
                const failure = readActionFailureEnvelope(receiptResponse);
                if (failure) throw new ProjectSourceTeamMoveReadFailure(failure);
                const page = decodeDeploymentReceiptHistoryPageV1(receiptResponse, header.id);
                if (!page.ok) return refuse(page.error);
                receipts.push(...page.items);
                receiptCursor = page.nextCursor ?? undefined;
                if (!receiptCursor) break;
                receiptResponse = await ports.deploymentAction('deployments.receipts.list', { serverId: input.serverId,
                    environmentId: header.id, cursor: receiptCursor }, context);
            }
            if (domainsSettled.status === 'rejected') throw domainsSettled.reason;
            return { environment: detail.environment, targetLinks: detail.targetLinks, receipts, cleanupCompleteLinkIds,
                domainArtifactIds: domainsSettled.value };
        })),
        ports.readDefaults(source.id, context),
    ]);
    if (environmentsSettled.status === 'rejected') throw environmentsSettled.reason;
    if (defaultsSettled.status === 'rejected') throw defaultsSettled.reason;
    const environments = environmentsSettled.value;
    const defaults = defaultsSettled.value;
    if ('errorCode' in defaults) throw new ProjectSourceTeamMoveReadFailure(defaults);
    if (!defaults.ok) refuse(defaults.error);
    if (defaults.sourceRevision !== source.revision || defaults.projectSourceId !== source.id) refuse('source_conflict');
    const environmentArtifactIds = [...new Set(environments.flatMap(({ environment }) => environment.contentArtifactId ?? []))];
    const artifacts = [...new Set([...environments.flatMap(detail => [
        ...(detail.environment.contentArtifactId ?? []), ...detail.domainArtifactIds, ...detail.targetLinks.filter(hasDeploymentArtifactContentV1).map(link => link.contentArtifactId),
        ...detail.receipts.flatMap(receipt => receipt.contentArtifactId ?? []),
    ]), ...(defaults.content ? [defaults.content.contentArtifactId] : [])])];
    const documents = environmentArtifactIds.length ? await ports.readArtifactContents(environmentArtifactIds, context) : [];
    const opened = new Map(documents.map((document, index) => {
        if (document.status === 'rejected') {
            const failure = parseActionExecuteFailure(document.reason);
            throw new ProjectSourceTeamMoveReadFailure(failure ?? moveFailure('deployment_content_unavailable'));
        }
        return [environmentArtifactIds[index]!, document.value] as const;
    }));
    const machines = new Map<string, Set<MachineRole>>();
    const usedSecrets = new Map<string, Readonly<{ ref: string; resourceRevision: number }>>();
    const addMachine = (machineId: string | null | undefined, role: MachineRole) => {
        if (!machineId) return;
        const roles = machines.get(machineId) ?? new Set<MachineRole>();
        roles.add(role); machines.set(machineId, roles);
    };
    const details = environments.map(detail => {
        const environment = detail.environment;
        const decoded = environment.contentArtifactId === null && environment.deletedAtMs !== undefined ? null
            : readDeploymentEnvironmentArtifactV1(environment, environment.contentArtifactId === null ? null : opened.get(environment.contentArtifactId) ?? null);
        if (decoded && !decoded.ok) throw new ProjectSourceTeamMoveReadFailure({ ...decoded, errorCode: decoded.error });
        const content = decoded?.content ?? null;
        if (environment.deletedAtMs === undefined && content) {
            addMachine(environment.controllerMachineId, 'controller');
            addMachine(environment.buildMachineId, 'build');
            addMachine(environment.telemetryMachineId, 'telemetry');
            if (environment.ingress?.kind === 'edgeCaddy') addMachine(environment.ingress.edgeMachineId, 'edge');
            // Backup executes on this Environment's existing controller/runtime placement;
            // destination configuration is opaque provider data, never a Machine selector.
            if (content.backup && !('notNeeded' in content.backup)) addMachine(environment.controllerMachineId, 'backup');
            for (const binding of content.bindings) if (binding.source.kind === 'secret') {
                const reference = { ref: binding.source.ref, resourceRevision: binding.source.resourceRevision };
                usedSecrets.set(JSON.stringify([reference.ref, reference.resourceRevision]), reference);
            }
        }
        for (const link of detail.targetLinks) {
            const retained = environment.deletedAtMs !== undefined || link.deletedAtMs !== undefined || link.detachedAtMs !== undefined;
            if (retained && detail.cleanupCompleteLinkIds.has(link.id)) continue;
            for (const machineId of [...link.machines, ...(link.machineId ? [link.machineId] : [])]) {
                addMachine(machineId, link.role);
                if (retained) addMachine(machineId, 'cleanup');
            }
        }
        for (const receipt of detail.receipts) {
            if (!activeReceiptStates.has(receipt.state)) continue;
            addMachine(receipt.acceptedExecution?.controller.machineId, 'controller');
            addMachine(receipt.acceptedExecution?.builder?.machineId, 'build');
        }
        return { ...detail, content };
    });
    for (const detail of details) if (detail.environment.purpose === 'preview' && detail.environment.deletedAtMs === undefined) {
        const template = details.find(candidate => candidate.environment.id === detail.environment.previewTemplateEnvironmentId);
        if (!template || template.environment.purpose !== 'standard'
            || !template.targetLinks.some(link => link.id === detail.environment.previewTargetLinkId)) refuse('deployment_invalid');
    }
    const machineAccess = await Promise.all([...machines].map(async ([machineId, roles]) => {
        const response = await ports.machineAccessAction({ actionId: 'machines.access.grants.list',
            input: { serverId: input.serverId, machineId }, context, ...(context.signal ? { signal: context.signal } : {}) });
        const failure = readActionFailureEnvelope(response);
        if (failure) throw new ProjectSourceTeamMoveReadFailure(failure);
        const access = MachineAccessGrantsListResultV1Schema.parse(response);
        if ('kind' in access) return refuse(access.code);
        if (!access.canManage) return refuse('access_denied');
        return { machineId, roles: [...roles], encrypted: access.access.resourceMode === 'e2ee',
            withdrawDirectGrant: access.ownDirectGrant && access.custodian.accountId !== account.accountId };
    }));
    const tokenInventory = headers.length ? await ports.readApiTokens(headers.map(header => header.id), context) : [];
    if ('errorCode' in tokenInventory) throw new ProjectSourceTeamMoveReadFailure(tokenInventory);
    const tokens = tokenInventory;
    const triggerSets: WorkflowTriggerSetV1[] = [];
    if (headers.length) {
        const triggerResponse = await ports.workflowAction({ actionId: 'workflow.trigger.list', input: { scope: 'account_all' }, context, ...(context.signal ? { signal: context.signal } : {}) });
        if (triggerResponse === null) refuse('source_unavailable');
        if ('errorCode' in triggerResponse) throw new ProjectSourceTeamMoveReadFailure(triggerResponse);
        triggerSets.push(...WorkflowTriggerListResultV1Schema.parse(triggerResponse).sets);
    }
    if (triggerSets.some(set => set.health !== 'available')) refuse('source_unavailable');
    const environmentIds = new Set(headers.map(header => header.id));
    const triggers = triggerSets.flatMap(set => (set.context?.actionApprovals ?? []).filter(approval => approval.operation.steps.some(step => {
        const operand = step.actionId === 'action.invoke' && typeof step.input.input === 'object' && step.input.input !== null
            && !isArray(step.input.input) ? step.input.input : step.input;
        return typeof operand.environmentId === 'string' && environmentIds.has(operand.environmentId)
            && typeof operand.serverId === 'string' && ports.isSameHome(operand.serverId, input.serverId);
    })).map(approval => ({ automationId: set.automationId, triggerId: approval.triggerId, revision: set.revision,
        approvedByAccountId: approval.operation.approvedBy.accountId, steps: approval.operation.steps })));
    await account.assertCurrent(context);
    context.signal?.throwIfAborted();
    return { input, source, environments: details, artifacts, machines: machineAccess, usedSecrets: [...usedSecrets.values()],
        ciTokens: tokens, triggers, defaults: defaults };
}
async function readSourceMoveDomainArtifacts(ports: ProjectSourceTeamMoveReadPortsV1,
    address: Readonly<{ serverId: string; environmentId: string }>, context: ActionExecutorContext): Promise<string[]> {
    const artifactIds: string[] = [];
    let cursor: string | null = null;
    do {
        const response = await ports.deploymentAction(DEPLOYMENT_DOMAIN_LIST_ACTION_ID_V1, { ...address, ...(cursor ? { cursor } : {}) }, context);
        const failure = readActionFailureEnvelope(response);
        if (failure) throw new ProjectSourceTeamMoveReadFailure(failure);
        const page = DeploymentDomainListResultV1Schema.parse(response);
        if (!page.ok) refuse(page.error);
        if (page.environmentId !== address.environmentId) refuse('deployment_invalid');
        artifactIds.push(...page.domains.filter(hasDeploymentArtifactContentV1).map(domain => domain.contentArtifactId));
        cursor = page.nextCursor;
    } while (cursor);
    return artifactIds;
}

export type ProjectSourceTeamMoveInventory = Awaited<ReturnType<typeof readProjectSourceTeamMoveInventoryV1>>;
export function projectSourceTeamMoveInputKey(input: ProjectSourcesMoveToTeamInputV1): string {
    return JSON.stringify([input.serverId, input.sourceId, input.expectedRevision, input.teamId, input.requestKey]);
}

/** Every host prepares the same Source-scoped review before the Action asks a person. */
type ProjectSourceTeamMovePreparationV1 = Required<Pick<ActionExecutorDeps, 'prepareHostReviewedChildren'>> & Readonly<{
    prepare(raw: unknown, context: ActionExecutorContext): Promise<ProjectSourceTeamMoveInventory>;
    prepareFailure(error: unknown): ActionExecuteFailure;
    buildApprovalPreview(raw: unknown, context: ActionExecutorContext, defaultPreview: unknown): Promise<unknown>;
}>;
export function createProjectSourceTeamMovePreparationV1(account: ProjectSourceTeamMoveAccountV1, ports: ProjectSourceTeamMoveReadPortsV1): ProjectSourceTeamMovePreparationV1 {
    let preparation: Readonly<{ key: string; value: Promise<ProjectSourceTeamMoveInventory> }> | undefined;
    const prepare = (raw: unknown, context: ActionExecutorContext) => {
        const input = ProjectSourcesMoveToTeamInputV1Schema.parse(withoutClientActionInput(raw));
        const key = projectSourceTeamMoveInputKey(input);
        if (preparation && preparation.key !== key) throw new ProjectSourceTeamMoveReadFailure(moveFailure('plan_changed'));
        preparation ??= { key, value: readProjectSourceTeamMoveInventory(account, input, context, ports) };
        return preparation.value;
    };
    const prepareFailure = (error: unknown): ActionExecuteFailure => {
        if (error instanceof ProjectSourceTeamMoveReadFailure) return 'errorCode' in error.result ? error.result : moveFailure(error.result.error);
        const refusal = parseActionExecuteFailure(error);
        if (refusal) return refusal;
        if (account.invocationSignal?.aborted) return moveFailure('cancelled');
        if (error instanceof Error && 'code' in error && typeof error.code === 'string') return moveFailure(error.code);
        return moveFailure('action_failed');
    };
    const role = (kind: string, id: string) => `${kind}:${id}`;
    const teamPrincipal = (teamId: string) => ({ kind: 'team' as const, teamId });
    const childPlan = (inventory: ProjectSourceTeamMoveInventory): HostReviewedChildrenPlanV1 => {
        const { input } = inventory;
        const children: HostReviewedChildrenPlanV1['children'][number][] = [];
        for (const machine of inventory.machines) {
            children.push({ action: 'machines.access.grant.set', role: role('machine', machine.machineId),
                input: { serverId: input.serverId, machineId: machine.machineId, principal: teamPrincipal(input.teamId), level: 'admin' } });
            if (machine.withdrawDirectGrant) children.push({ action: 'machines.access.grant.remove', role: role('withdraw-machine', machine.machineId),
                input: { serverId: input.serverId, machineId: machine.machineId, principal: { kind: 'account', accountId: account.accountId } } });
        }
        inventory.usedSecrets.forEach((_secret, index) => children.push({ action: 'secrets.shared.create', role: role('secret', String(index)) }));
        for (const artifactId of inventory.artifacts) children.push({ action: 'artifact.access.grants.set', role: role('artifact', artifactId),
            input: { artifactId, principal: teamPrincipal(input.teamId), accessLevel: 'admin' } });
        for (const detail of inventory.environments) if (detail.environment.deletedAtMs === undefined
            && detail.content?.bindings.some(binding => binding.source.kind === 'secret')) {
            children.push({ action: 'deployments.bindings.set', role: role('bindings', detail.environment.id),
                scopeInput: { serverId: input.serverId, environmentId: detail.environment.id } },
                { action: 'artifact.access.grants.set', role: role('binding-artifact', detail.environment.id) });
        }
        if (inventory.source.owner?.kind !== 'team' || inventory.source.owner.teamId !== input.teamId) {
            children.push({ action: 'projects.sources.update', role: 'source-owner', input: {
                serverId: input.serverId, sourceId: input.sourceId, expectedRevision: input.expectedRevision, patch: { owner: teamPrincipal(input.teamId) },
            } });
        }
        for (const token of inventory.ciTokens) children.push(
            { action: 'account.apiTokens.create', role: role('token-create', token.tokenId) },
            { action: 'account.apiTokens.revoke', role: role('token-revoke', token.tokenId), input: { tokenId: token.tokenId } },
        );
        for (const trigger of inventory.triggers) children.push({ action: 'workflow.trigger.update', role: role('trigger', `${trigger.automationId}/${trigger.triggerId}`) });
        // A new grant response identifies only this actor's removable explicit grant.
        // Intrinsic Artifact/Machine custody and unrelated audiences are never withdrawn.
        for (const artifactId of inventory.artifacts) children.push({ action: 'artifact.access.grants.remove', role: role('withdraw-artifact', artifactId),
            input: { artifactId, principal: { kind: 'account', accountId: account.accountId } } });
        if (inventory.source.audience.some(grant => grant.principal.kind === 'account' && grant.principal.accountId === account.accountId)) {
            children.push({ action: 'projects.sources.update', role: 'withdraw-source-audience' });
        }
        return { children };
    };
    return { prepare, prepareFailure,
        prepareHostReviewedChildren: async request => {
            if (request.actionId !== PROJECT_SOURCE_MOVE_TO_TEAM_ACTION_ID_V1) return null;
            try { return childPlan(await prepare(request.input, request.context)); }
            catch (error) { return prepareFailure(error); }
        },
        buildApprovalPreview: async (raw, context, defaultPreview) => {
            try {
                const inventory = await prepare(raw, context);
                return { ...(defaultPreview && typeof defaultPreview === 'object' ? defaultPreview : {}), moveToTeam: {
                    teamId: inventory.input.teamId, source: inventory.source,
                    environments: inventory.environments.map(({ environment, content, targetLinks, receipts }) => ({
                        environmentId: environment.id, name: content?.name ?? environment.id, revision: environment.revision, purpose: environment.purpose,
                        ...(environment.deletedAtMs === undefined ? {} : { deletedAtMs: environment.deletedAtMs }),
                        ...(environment.previewTemplateEnvironmentId ? { previewTemplateEnvironmentId: environment.previewTemplateEnvironmentId } : {}),
                        targetLinkIds: targetLinks.map(link => link.id), receiptIds: receipts.map(receipt => receipt.id),
                    })), machines: inventory.machines.map(({ machineId, roles, encrypted }) => ({ machineId, roles, encrypted })),
                    withdrawal: { accountId: account.accountId, artifactIds: inventory.artifacts,
                        removableMachineIds: inventory.machines.filter(machine => machine.withdrawDirectGrant).map(machine => machine.machineId) },
                    usedSecrets: inventory.usedSecrets, artifactIds: inventory.artifacts,
                    ciTokens: inventory.ciTokens.map(({ tokenId, label, hasUnattendedTeamAccess, activeChildCount, parentTokenId }) =>
                        ({ tokenId, label, hasUnattendedTeamAccess, activeChildCount, parentTokenId })),
                    triggers: inventory.triggers.map(({ automationId, triggerId, revision, approvedByAccountId }) =>
                        ({ automationId, triggerId, revision, approvedByAccountId })),
                    previews: inventory.environments.filter(detail => detail.environment.purpose === 'preview').map(({ environment }) => ({
                        environmentId: environment.id, previewTemplateEnvironmentId: environment.previewTemplateEnvironmentId,
                        previewTargetLinkId: environment.previewTargetLinkId,
                    })),
                } };
            } catch (error) { return prepareFailure(error); }
        }
    };
}
