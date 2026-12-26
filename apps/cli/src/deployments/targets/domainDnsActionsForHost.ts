import { DeploymentActionOutputSchemasV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentDomainDnsInputV1Schema, DeploymentDomainDnsRecordResultV1Schema, DeploymentDomainDnsResultV1Schema } from '@happier-dev/protocol/deployments/deploymentDomainDnsV1';
import { isDeploymentDomainDnsActionIdV1, isDeploymentDomainDnsVerifyActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import type { ActionExecutorContext, ActionExecutorDeps, ActionExecuteResult } from '@happier-dev/protocol';
import { isRecord } from '@happier-dev/protocol/common/records';
import { readDeploymentDomainArtifactV1 } from '@happier-dev/deployments';
import type { createOwnServerDomainActions } from './ownServer/ownServerDomainActions';
import { buildDomainDnsRecordChildren } from './domainDnsRecords';
import { projectDeploymentFailure } from '../deploymentFailure';
import { isActionExecuteFailure, isActionOutcomeUnknownErrorCodeV1, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { HostReviewedChildrenDomainPreparationV1 } from '@happier-dev/protocol/actions/executor/types';

export { buildDomainDnsRecordChildren } from './domainDnsRecords';
type Host = Pick<Parameters<typeof createOwnServerDomainActions>[0], 'storage' | 'open' | 'readEnvironment'>;
type DomainDnsRecord = ReturnType<(typeof DeploymentDomainDnsResultV1Schema)['parse']>['records'][number];
type Preparation = Parameters<NonNullable<ActionExecutorDeps['prepareHostReviewedChildren']>>[0];

/** DNS uses the existing Domain read/admission and reviewed child port; it does not settle route or application state. */
export function createDomainDnsActionsForHost(host: Host) {
    async function prepare(request: Preparation): Promise<HostReviewedChildrenDomainPreparationV1> {
        if (!isDeploymentDomainDnsActionIdV1(request.actionId)) return null;
        const input = DeploymentDomainDnsInputV1Schema.parse(request.input);
        const environment = await host.readEnvironment({ environmentId: input.environmentId, context: request.context });
        if (environment.environment.revision !== input.expectedRevision) return projectDeploymentFailure('deployment_conflict');
        const read = await host.storage('deployments.domains.get', { serverId: input.serverId,
            environmentId: input.environmentId, domainId: input.domainId }, request.context);
        if (isActionExecuteFailure(read)) return read;
        const parsed = DeploymentActionOutputSchemasV1['deployments.domains.get'].parse(read);
        if (!parsed.ok) return projectDeploymentFailure(parsed.error);
        if (parsed.domain.revision !== input.expectedDomainRevision || parsed.domain.deletedAtMs !== undefined)
            return projectDeploymentFailure('deployment_conflict');
        const opened = readDeploymentDomainArtifactV1(parsed.domain, parsed.domain.contentArtifactId === null ? null : await host.open(parsed.domain.contentArtifactId, request.context));
        if (!opened.ok) return projectDeploymentFailure(opened.error, opened);
        return buildDomainDnsRecordChildren(input, opened.content);
    }
    async function execute(actionId: string, raw: unknown, context: ActionExecutorContext): Promise<ActionExecuteResult | null> {
        if (!isDeploymentDomainDnsActionIdV1(actionId)) return null;
        const input = DeploymentDomainDnsInputV1Schema.parse(raw);
        const port = context.hostReviewedChild;
        const children = port?.preparedChildren?.filter(child => child.role?.startsWith('domain-dns:'));
        if (!port || !children?.length) return projectDeploymentFailure('action_forbidden');
        context.signal?.throwIfAborted();
        const records: DomainDnsRecord[] = [];
        const add = (child: (typeof children)[number], result: DomainDnsRecord['result']) => {
            // Prepared input was validated by the selected plugin Action at admission.
            const selected = child.input as Readonly<{ name: string; type: string }>;
            records.push({ name: selected.name, type: selected.type, result });
        };
        const failures: ActionExecuteFailure[] = [];
        if (isDeploymentDomainDnsVerifyActionIdV1(actionId)) {
            const reads = await Promise.all(children.map(child => port.invoke(child)));
            for (const [index, child] of children.entries()) {
                const result = reads[index]!;
                if (!result.ok) return result;
                const observed = DeploymentDomainDnsRecordResultV1Schema.safeParse(result.result);
                if (!observed.success) return projectDeploymentFailure('invalid_action_transport_output');
                add(child, observed.data);
            }
        } else for (const child of children) {
            // Writes to one zone follow each other, because a DNS host may refuse overlapping changes to it. A refused
            // record leaves the others to be tried: a person may keep a live CNAME and still need the TXT after it.
            if (context.signal?.aborted) { failures.push(projectDeploymentFailure('cancelled')); break; }
            const result = await port.invoke(child);
            const observed = result.ok ? DeploymentDomainDnsRecordResultV1Schema.safeParse(result.result) : null;
            if (observed?.success) { add(child, observed.data); continue; }
            // A write whose answer can't be read may have run.
            const failure = result.ok ? projectDeploymentFailure('outcome_unknown') : result;
            failures.push(failure);
            const code = failure.errorCode;
            add(child, { kind: isActionOutcomeUnknownErrorCodeV1(code) ? 'unknown' : 'refused', code });
        }
        const failure = failures.find(({ errorCode }) => !isActionOutcomeUnknownErrorCodeV1(errorCode)) ?? failures[0];
        if (failure) return { ...failure, details: { ...(isRecord(failure.details) ? failure.details : {}), records },
            ...(records.some(({ result }) => result.kind === 'pending' || result.kind === 'unknown') ? { effectAttempted: true } : {}) };
        return { ok: true, result: DeploymentDomainDnsResultV1Schema.parse({ ok: true, domainId: input.domainId, records }) };
    }
    return Object.assign(prepare, { execute });
}
