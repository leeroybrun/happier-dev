import * as React from 'react';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import type { DeploymentEnvironmentDetailV1 } from '@happier-dev/deployments/contracts/v1';
import type { DeploymentReadControllerV1, DeploymentReadDemandV1, DeploymentReadSnapshotV1 } from '@happier-dev/deployments';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import type { UiActionOperation } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { randomUUID } from '@/platform/randomUUID';
import type { createDeploymentActions } from './deploymentActions';
import { readDeploymentActionError, readDeploymentActionResult, type DeploymentActionOutcome } from './deploymentActionOutcome';
import { useReceiptRead } from './useDeploymentReads';
import { deploymentManagedRetention, type DeploymentRetentionChoiceValue } from './DeploymentRetentionChoice';
import type { DeploymentTeardownVolumesV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import type { DeploymentNativeCleanupWarningV1 } from '@happier-dev/protocol/deployments/deploymentReceiptResultV1';
import type { DeploymentRuntimeReinstallV1 } from '@happier-dev/protocol/deployments/deploymentFailureRecoveryV1';
import type { DeploymentBrokerGrantCloseV1 } from '@happier-dev/protocol/deployments/deploymentBrokerGrantV1';

/** Only the target-membership Actions: a page passes the subset it holds. */
type Actions = Pick<ReturnType<typeof createDeploymentActions>, 'deleteEnvironment' | 'unlink' | 'teardown' | 'link' | 'setBindings'>
    & Partial<Pick<ReturnType<typeof createDeploymentActions>, 'closeBrokerGrants'>>;
/** Broker grant closes the Home could not get acknowledged; the requester's result offers their Retry. */
type PendingGrantCloses = Readonly<{ pendingBrokerGrantCloses?: readonly DeploymentBrokerGrantCloseV1[] }>;
const pendingGrantCloses = (result: PendingGrantCloses): PendingGrantCloses =>
    result.pendingBrokerGrantCloses?.length ? { pendingBrokerGrantCloses: result.pendingBrokerGrantCloses } : {};
export type DeploymentEnvironmentDeleteChoice = Readonly<{ kind: 'detachKeepRunning' }>
    | Readonly<{ kind: 'afterTeardown'; deploymentIds: readonly string[] }>;
export type DeploymentTargetUnlinkChoice = Readonly<{ kind: 'detachKeepRunning' }>
    | Readonly<{ kind: 'afterTeardown'; deploymentId?: string }>;
export type DeploymentEnvironmentDeletionOutcome = DeploymentActionOutcome
    | (Readonly<{ kind: 'deleted'; detached: boolean; nativeCleanupWarnings?: readonly DeploymentNativeCleanupWarningV1[] }> & PendingGrantCloses)
    | (Readonly<{ kind: 'unlinked'; targetLinkId: string; detached: boolean }> & PendingGrantCloses)
    | Readonly<{ kind: 'linked'; targetLinkId: string }>
    | Readonly<{ kind: 'reinstalled'; targetLinkId: string; replacedTargetLinkId: string }>;
/** The Machine a runtime link names, with the installation the target link records, and the retention choice made for it. */
export type DeploymentLinkMachine = Readonly<{ machineId: string; installationId: string; retention?: DeploymentRetentionChoiceValue }>;
export type DeploymentEnvironmentDeletionOptions = Readonly<{
    environmentId: string;
    lifetime: ServerAccountScopeLifetime | null;
    snapshot: DeploymentReadSnapshotV1<DeploymentEnvironmentDetailV1>;
    actions: Actions | null;
    controller: DeploymentReadControllerV1 | null;
    demand: DeploymentReadDemandV1;
}>;

/** Final record dispositions use Actions; receipt lifecycle stays with the shared pushed read owner. */
export function useDeploymentEnvironmentDeletion(options: DeploymentEnvironmentDeletionOptions) {
    const lifetime = options.lifetime;
    const scope = React.useMemo(() => ({ lifetime, environmentId: options.environmentId }), [lifetime, options.environmentId]);
    const flight = React.useRef<Readonly<{ scope: typeof scope; controller: AbortController }> | null>(null);
    const subscribe = React.useCallback((listener: () => void) => {
        const watch = lifetime?.onRetire(() => { flight.current?.controller.abort(); listener(); });
        return () => watch?.dispose();
    }, [lifetime]);
    const readCurrent = React.useCallback(() => lifetime?.isCurrent() === true, [lifetime]);
    const isCurrent = React.useSyncExternalStore(subscribe, readCurrent, readCurrent);
    const [state, setState] = React.useState<Readonly<{
        scope: typeof scope; busy: boolean; outcome: DeploymentEnvironmentDeletionOutcome | null;
    }> | null>(null);
    const current = React.useRef({ options, scope });
    current.current = { options, scope };
    const outcome = isCurrent && state?.scope === scope ? state.outcome : null;
    const busy = isCurrent && state?.scope === scope && state.busy;
    const detail = isCurrent && options.snapshot.value?.environment.id === options.environmentId ? options.snapshot.value : null;
    const canDelete = options.snapshot.status === 'ready' && detail?.environment.capabilities.delete === true && options.actions !== null;
    const receipt = useReceiptRead(options.controller, isCurrent ? options.environmentId : null,
        outcome?.kind === 'receipt' ? outcome.deploymentId : null, options.demand);
    React.useEffect(() => () => {
        if (flight.current?.scope === scope) { flight.current.controller.abort(); flight.current = null; }
    }, [scope]);

    async function run(effect: (actions: Actions, detail: DeploymentEnvironmentDetailV1, operation: UiActionOperation) =>
        Promise<DeploymentEnvironmentDeletionOutcome>, operation?: UiActionOperation,
    capability: 'delete' | 'manageTargets' = 'delete'): Promise<DeploymentEnvironmentDeletionOutcome> {
        const now = current.current;
        const refuse = (code: string): DeploymentEnvironmentDeletionOutcome => ({ kind: 'refused', reason: 'other', code });
        if (now.scope !== scope || !lifetime?.isCurrent()) return refuse('action_account_scope_changed');
        if (flight.current?.scope === scope) return refuse('action_in_progress');
        const value = now.options.snapshot.value;
        if (now.options.snapshot.status !== 'ready' || value?.environment.id !== scope.environmentId) {
            return refuse(now.options.snapshot.failure?.code ?? 'deployment_unavailable');
        }
        if (!value.environment.capabilities[capability]) return refuse('deployment_access_denied');
        if (!now.options.actions) return refuse('client_required');
        if (operation?.signal?.aborted) return refuse('cancelled');
        const controller = new AbortController();
        const abort = () => controller.abort();
        operation?.signal?.addEventListener('abort', abort, { once: true });
        if (operation?.signal?.aborted) controller.abort();
        flight.current = { scope, controller };
        setState({ scope, busy: true, outcome: null });
        try {
            controller.signal.throwIfAborted();
            let result: DeploymentEnvironmentDeletionOutcome;
            try { result = await effect(now.options.actions, value, { ...operation, signal: controller.signal }); }
            catch (error) { result = readDeploymentActionError(error); }
            if (current.current.scope !== scope || !lifetime.isCurrent()) return refuse('action_account_scope_changed');
            // The Action owns settlement. A local cleanup or abort cannot undo its terminal result.
            if (flight.current?.controller === controller) setState({ scope, busy: false, outcome: result });
            return result;
        } finally {
            operation?.signal?.removeEventListener('abort', abort);
            if (flight.current?.controller === controller) {
                flight.current = null;
                setState(previous => previous?.scope === scope ? { ...previous, busy: false } : previous);
            }
        }
    }

    function deleteEnvironment(choice: DeploymentEnvironmentDeleteChoice, operation?: UiActionOperation) {
        return run(async (actions, value, invoked) => {
            const result = await actions.deleteEnvironment({ environmentId: value.environment.id,
                expectedRevision: value.environment.revision, requestKey: operation?.actionRequestId ?? randomUUID(),
                ...(choice.kind === 'detachKeepRunning' ? { detachKeepRunning: true }
                    : { teardownDeploymentIds: [...choice.deploymentIds] }) }, invoked);
            return result.ok ? { kind: 'deleted', detached: result.detached, ...pendingGrantCloses(result) }
                : readDeploymentActionResult(result, 'refused');
        }, operation);
    }
    async function unlinkTarget(actions: Actions, input: Parameters<Actions['unlink']>[0], operation: UiActionOperation): Promise<DeploymentEnvironmentDeletionOutcome> {
        const result = await actions.unlink(input, operation);
        return result.ok ? { kind: 'unlinked', targetLinkId: result.targetLinkId, detached: result.detached,
            ...pendingGrantCloses(result) } : readDeploymentActionResult(result, 'refused');
    }
    function unlink(targetLinkId: string, choice: DeploymentTargetUnlinkChoice, operation?: UiActionOperation) {
        return run(async (actions, value, invoked) => {
            const link = value.targetLinks.find(item => item.targetLink.id === targetLinkId)?.targetLink;
            if (!link) return { kind: 'refused', reason: 'other', code: 'deployment_unavailable' };
            return unlinkTarget(actions, { environmentId: value.environment.id, expectedRevision: value.environment.revision,
                targetLinkId: link.id, expectedTargetLinkRevision: link.revision, requestKey: operation?.actionRequestId ?? randomUUID(),
                ...(choice.kind === 'detachKeepRunning' ? { detachKeepRunning: true }
                    : choice.deploymentId ? { teardownDeploymentId: choice.deploymentId } : {}) }, invoked);
        }, operation);
    }
    /** Link or replace Happier's own server arm; the Action owner authors its content. */
    function link(machine: DeploymentLinkMachine, operation?: UiActionOperation) {
        return run(async (actions, value, invoked) => {
            const previous = value.targetLinks.find(item => item.targetLink.id === value.environment.runtimeTargetLinkId)?.targetLink;
            const linked = await actions.link({ environmentId: value.environment.id, expectedRevision: value.environment.revision,
                targetId: 'own-server', role: 'runtime', machines: [{ machineId: machine.machineId, installationId: machine.installationId }],
                ...(previous ? { replacesLinkId: previous.id, expectedTargetLinkRevision: previous.revision } : {}),
                ...deploymentManagedRetention(machine.retention ?? 'alwaysOn'),
                requestKey: operation?.actionRequestId ?? randomUUID() }, invoked);
            if (!linked.ok) return readDeploymentActionResult(linked);
            const hasBindings = (value.content?.bindings.length ?? 0) > 0 || (value.savedSecretRevisions?.length ?? 0) > 0;
            if (hasBindings && value.environment.capabilities.manageBindings) {
                const sealed = await actions.setBindings({ environmentId: value.environment.id, expectedRevision: linked.revision,
                    set: [], remove: [] }, invoked);
                if (!sealed.ok) return readDeploymentActionResult(sealed, 'refused');
            }
            return { kind: 'linked', targetLinkId: linked.targetLinkId };
        }, operation, 'manageTargets');
    }
    /**
     * Reinstall on this Machine (the read's `runtimeReinstall`), the first two of its ordered Actions
     * (`DEPLOYMENT_MACHINE_REINSTALL_ACTION_IDS_V1`): relink the same target to each Machine's current installation, then
     * save the bindings unchanged, which re-seals them there. The page's own Deploy is the third.
     */
    function reinstall(machines: DeploymentRuntimeReinstallV1['machines'], operation?: UiActionOperation) {
        return run(async (actions, value, invoked) => {
            const previous = value.targetLinks.find(item => item.targetLink.id === value.environment.runtimeTargetLinkId)?.targetLink;
            if (!previous || previous.source.kind !== 'host') return { kind: 'refused', reason: 'other', code: 'deployment_unavailable' };
            const linked = await actions.link({ environmentId: value.environment.id, expectedRevision: value.environment.revision,
                targetId: previous.source.id, role: 'runtime',
                machines: machines.map(machine => ({ machineId: machine.machineId, installationId: machine.currentInstallationId })),
                replacesLinkId: previous.id, expectedTargetLinkRevision: previous.revision,
                requestKey: operation?.actionRequestId ?? randomUUID() }, invoked);
            if (!linked.ok) return readDeploymentActionResult(linked);
            const sealed = await actions.setBindings({ environmentId: value.environment.id, expectedRevision: linked.revision,
                set: [], remove: [] }, invoked);
            return sealed.ok ? { kind: 'reinstalled', targetLinkId: linked.targetLinkId, replacedTargetLinkId: previous.id }
                : readDeploymentActionResult(sealed, 'refused');
        }, operation, 'manageTargets');
    }
    /**
     * Delete settles at the teardown owner. A native Unlink uses the target-only teardown receipt to dispose of the link.
     */
    function stopAndRemove(targetLinkId: string | null, operation?: UiActionOperation, volumes?: DeploymentTeardownVolumesV1,
        options?: Readonly<{ providerRemoval?: 'unlink' | 'delete'; removeEnvironment?: false }>) {
        return run(async (actions, value, invoked) => {
            const link = targetLinkId ?? value.environment.runtimeTargetLinkId ?? null;
            const nativeUnlink = targetLinkId !== null && options?.providerRemoval === undefined;
            const target = nativeUnlink ? value.targetLinks.find(item => item.targetLink.id === targetLinkId)?.targetLink : undefined;
            if (nativeUnlink && !target) return { kind: 'refused', reason: 'other', code: 'deployment_unavailable' };
            const torn = await actions.teardown({ environmentId: value.environment.id, reason: 'manual',
                ...(link ? { targetLinkId: link } : {}), ...(volumes ? { volumes } : {}), requestKey: randomUUID(),
                ...(options?.providerRemoval ? { providerRemoval: options.providerRemoval } : {}),
                ...(nativeUnlink || options?.removeEnvironment === false ? {} : { removeEnvironment: true as const }) },
            { ...invoked, confirmed: true });
            if (torn.ok && 'environmentRemoved' in torn && torn.environmentRemoved === true) {
                return { kind: 'deleted', detached: false,
                    ...('nativeCleanupWarnings' in torn && torn.nativeCleanupWarnings?.length
                        ? { nativeCleanupWarnings: torn.nativeCleanupWarnings } : {}),
                    ...('pendingBrokerGrantCloses' in torn ? pendingGrantCloses(torn) : {}) };
            }
            if (target && torn.ok && 'state' in torn && torn.state === 'succeeded' && torn.deploymentId) {
                return unlinkTarget(actions, { environmentId: value.environment.id, expectedRevision: torn.revision,
                    targetLinkId: target.id, expectedTargetLinkRevision: target.revision + 1,
                    requestKey: operation?.actionRequestId ?? randomUUID(), teardownDeploymentId: torn.deploymentId },
                { ...invoked, confirmed: true });
            }
            // A provider unlink settles at once, as `teardown` below reads the same result.
            if (torn.ok && 'detached' in torn) return { kind: 'unlinked', targetLinkId: torn.targetLinkId, detached: torn.detached,
                ...pendingGrantCloses(torn) };
            return readDeploymentActionResult(torn, 'refused');
        }, operation);
    }
    /** No fabricated resource inventory: the native owner must supply the exact prepared teardown operand. */
    function teardown(input: Parameters<Actions['teardown']>[0], operation?: UiActionOperation) {
        return run(async (actions, value, invoked) => {
            if (input.environmentId !== value.environment.id
                || 'expectedRevision' in input && input.expectedRevision !== value.environment.revision) {
                return { kind: 'refused', reason: 'other', code: 'deployment_conflict' };
            }
            const result = await actions.teardown(input, invoked);
            return result.ok && 'detached' in result
                ? { kind: 'unlinked', targetLinkId: result.targetLinkId, detached: result.detached, ...pendingGrantCloses(result) }
                : readDeploymentActionResult(result, 'refused');
        }, operation);
    }
    return { canDelete, busy, outcome, receipt: receipt.snapshot, refreshReceipt: receipt.refresh,
        canLink: options.snapshot.status === 'ready' && detail?.environment.capabilities.manageTargets === true
            && options.actions !== null,
        deleteEnvironment, unlink, teardown, stopAndRemove, link, reinstall,
        closeBrokerGrants: options.actions?.closeBrokerGrants ?? null,
        cancel: () => { if (flight.current?.scope === scope) flight.current.controller.abort(); },
        clearOutcome: () => { if (current.current.scope === scope && !flight.current) setState(null); },
        review: {
            deleteSpec: getActionSpec('deployments.environments.delete'), unlinkSpec: getActionSpec('deployments.targets.unlink'),
            teardownSpec: getActionSpec('deployments.teardown'),
            volumeEffect: 'notTouchedByDisposition' as const,
            teardownPreparation: 'controllerPrepared' as const,
            retainedTargets: detail?.targetLinks.map(({ targetLink }) => ({ id: targetLink.id, role: targetLink.role,
                targetKind: targetLink.targetKind, state: targetLink.state, machines: targetLink.machines,
                activeDeploymentId: targetLink.state === 'detached' || targetLink.detachedAtMs !== undefined
                    ? null : targetLink.activeDeploymentId ?? null })) ?? [],
            detach: { managementAndAlertsCease: true as const, runningSecretBytesMayRemain: true as const,
                rotateUpstreamToInvalidate: true as const, ongoingCosts: 'unknown' as const },
        },
    };
}
