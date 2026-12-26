import { isManagedMachineEnrollmentRequester, ManagedMachineReadError, readManagedMachineCreation } from './managedMachineCreation';
import * as React from 'react';
import { View } from 'react-native';
import { useRevealSelectedRow } from '@/components/ui/lists/collection/useRevealSelectedRow';
import { useUnistyles } from 'react-native-unistyles';
import { HOSTED_SANDBOX_DELETE_AFTER_MS, isManagedOpaquePresetMachineV1, type ManagedMachineFullV1, type ManagedMachineReadSnapshotV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1, MANAGED_DELETE_ACTION_ID_V1, MANAGED_RESIZE_ACTION_ID_V1, isManagedCreatorActionIdV1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { StoredMachinePublishedDaemonStateV1Schema } from '@happier-dev/protocol/machines/machinePublishedContentV1';
import type { DevcontainerEffectReviewV1 } from '@happier-dev/protocol/machines/managed/devcontainerV1';
import { ManagedMachineActionOutputSchemasV1, type ManagedMachineActionIdV1, type ManagedGuestDiagnosticsV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import type { MachineRetentionPolicyV1 } from '@happier-dev/protocol/account/settings/machineRetentionDefaultsV1';
import { isMachineRetainedWakeEligibleV1, supportedMachineRetentionEffectsV1 } from '@happier-dev/protocol/machines/managed/resolveMachineRetentionPolicyV1';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { readInputPath } from '@happier-dev/protocol/inputs';
import { projectActionFailureCauseV1, readActionErrorCodeV1, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';

import { Icon } from '@/components/ui/icons/Icon';
import { AttentionBanner } from '@/components/ui/lists/AttentionBanner';
import { presentManagedDeleteWarning } from '@/components/machines/managed/managedDeleteResultPresentation';
import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { useActionApprovalContinuation } from '@/components/approvals/useActionApprovalContinuation';
import { resumeActionExecutionResult } from '@/components/approvals/actionApprovalContinuation';
import { Item } from '@/components/ui/lists/Item';
import { SectionContentRow } from '@/components/ui/lists/SectionContentRow';
import { SectionButtonRow } from '@/components/ui/lists/SectionButtonRow';
import { Typography } from '@/constants/Typography';
import { Text } from '@/components/ui/text/Text';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { useServerScopedMachine, useMachineListForServer } from '@/sync/domains/state/storage';
import { useServerScopedMachineLabel } from '@/sync/store/hooks';
import { useOpenManagedMachineApprovalIds } from '@/hooks/inbox/useOpenManagedMachineStartApprovalId';
import { resolveActionTitle } from '@/text/actionTitles';
import { getServerProfileById, resolveServerProfileScopeIdForIdentifier } from '@/sync/domains/server/serverProfiles';
import { resolveHomeDisplayLabel } from '@/components/settings/server/homeDisplayName';
import type { ServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import type { FrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { observeHomeActionOutcome } from '@/sync/ops/home/homeActionOutcome';
import { homeDomainFailureCode, homeDomainFailureFromActionFailure } from '@/sync/api/home/homeDomainActions';
import { publishHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { describeMachinePresenceLine } from '@/utils/sessions/machinePresenceLine';
import { canStartAsleepManagedMachine, resolveManagedAsleepWake, resolveManagedWakeAvailability } from '@/sync/domains/pending/managedWakeProjection';
import { useMachineReachabilityRevision } from '@/sync/domains/machines/reachability/useMachineReachabilityRevision';
import { useMachinePresenceNowMs } from '@/hooks/machine/useMachinePresenceNowMs';
import { useMachineActivity } from '@/hooks/machine/useMachineActivity';
import { readMachineActivity } from '@/sync/domains/machines/machineActivity';
import { getMachineDisplayName, isMachineDisplayHydrating, readDisplayedMachineName } from '@/utils/sessions/machineDisplayNames';
import { ItemLoadStateRows } from '@/components/ui/lists/ItemLoadStateRows';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { requestOpenExternalUrl as openExternalUrl } from '@/utils/url/requestOpenExternalUrl';
import { t } from '@/text';
import type { ManagedReceiptModel } from './MachineConfigurationReceipt';
import { ManagedReceiptColumns } from './ManagedReceiptPageLayout';
import { ManagedMachineResize } from './ManagedMachineResize';
import { showManagedMachineCommandSheet } from './ManagedMachineCommandSheet';
import type { ManagedMachineActionOutputV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import type { PageHeaderMetaFact } from '@/components/ui/layout/PageHeader';
import { ManagedCreationScopeRuleSection } from './ManagedCreationScopeRuleSection';
import { ManagedMachineKeepControl, type ManagedMachineKeepControlProps } from './ManagedMachineKeepControl';
import { useLiveValue, useLiveValueChannel, type LiveValueChannel } from './liveValueChannel';
import { ManagedCreationProgress } from './ManagedCreationProgress';
import { buildManagedMachineConfigurationRoute } from './managedMachineConfigurationRoute';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { MachineDeleteAudience } from '@/components/sharing/machines/MachineDeleteAudience';
import { projectMachineManagedPresence, type MachineManagedPresence } from '@/utils/sessions/machinePresenceLine';
import { ManagedMachineControllerSection, ManagedMachinePolicySection, ManagedControllerMoveList } from './ManagedMachineDetailSections';
import { buildManagedConfigurationReceipt, managedCredentialReceiptTargets, managedSizeDimensions } from './managedConfigurationPresentation';
import { useQualifiedConnectedAccountTargetPresentations } from '@/hooks/server/connectedServices/useQualifiedConnectedAccountTargetPresentations';
import { describeKeepCosts, describeRetention, describeRetentionConsequence, formatRetentionDuration, retentionParking } from './managedRetentionPresentation';
import { describeManagedActionFailureDiagnostic, presentManagedReadFailure } from './managedNativeFailurePresentation';
import { resolveActionExecutionFailureMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { readMachineAvailabilityReason } from '@/sync/domains/surfaces/copy/resolveReasonCopy';
import { formatAsOfTime } from '@/utils/time/formatAsOfTime';
import { describeManagedLifecycleState, describeManagedNativePower, resolveManagedDestructiveAction, resolveManagedNativeEndState } from './managedLifecyclePresentation';
import { answerManagedCreationEstablish } from './managedCreationPrompt';
import { useMachineRecovery } from '@/hooks/machine/useMachineRecovery';
import { canPresentManagedMachineControl, canStartManagedMachine, managedConfirmedAbsenceState, managedCreationState, currentManagedCreationOperation, isManagedMachineBeingDeleted, describeManagedComputerKeyUnavailable, describeManagedCreation, isManagedCreationCanceledBeforeMade, isManagedMachineNotFound, isManagedMachineResourceAbsent, managedReceiptPowerIntents, readManagedInstallationPrompt, isManagedGuestPayloadStale, buildManagedInstallationRetryInput, type ManagedCreationContext } from './managedCreationPresentation';
import { openInboxMachineSignInTarget, useInboxMachineSignInItems } from '@/hooks/inbox/useInboxMachineSignInItems';
import type { InboxMachineSignInTarget } from '@/components/inbox/inboxItems';
import { describeMachineSignInRefusal, useMachineSignInConfirmation } from '@/components/inbox/cards/MachineSignInConfirm';
import { ManagedMachineFullAccessSection } from './ManagedMachineFullAccessSection';
import { useManagedMachineActionOperation } from '@/sync/domains/actionOperations/useActionOperations';
import { useManagedMachineOperationRead } from './useManagedMachineOperationRead';
import { readManagedMachinePolicyParent, readManagedMachineRebuildReview } from './managedMachinePolicyParent';
import { cloudComputerSizeFacts, describeCloudComputerHours, readCloudComputerAsleepHours } from './cloudComputerPresentation';
import { useCloudComputerOffer } from './useCloudComputerOffer';
import { useCloudComputerHoldsHours } from './useRunningCloudComputers';
import { useManagedMachineInventory, type ManagedMachineInventoryEntry } from './useManagedMachineInventory';
import { useManagedEnrolledMachine, type ManagedEnrolledMachine } from './useManagedEnrolledMachine';
export { useManagedEnrolledMachine, type ManagedEnrolledMachine };
import { ManagedMachineReadApprovalNotice } from './ManagedMachineReadApprovalNotice';
import { currentManagedMoveController, currentManagedMoveDestination, readManagedMachineMoveCandidate, type ManagedMachineMoveCandidate } from './managedMachineMoveCandidates';
import { useHappierCollectionLayout } from '@happier-dev/plugin-ui/presentation';
import { useDeviceType } from '@/utils/platform/responsive';
import { Modal } from '@/modal';
import type { CustomModalInjectedProps } from '@/modal/types';
import { buildManagedMachineDeleteInput, describeManagedMachineDeleteEffect, describeManagedMachineDeleteWork, qualifyManagedMachineDeleteReview, readManagedMachineDeleteRefusal, readManagedMachineDeleteSubject, sendAnsweredManagedMachineDelete, type ManagedMachineDeleteReview } from './managedMachineDeleteReview';
import { CloudComputerMark, MANAGED_PROVISIONER_MARK_SIZE, useManagedProvisionerPresentation } from './useManagedProvisionerPresentation';
import { SETTINGS_ROUTES } from '@/components/settings/catalog/routes';
import { projectManagedMachineApproval, shouldReleaseManagedMachinePendingOnApproval } from './managedMachineDetailPresentation';
import { prepareMachineSetupPresetApplyInput } from './machineSetupApply';
import { presentConnectSheet } from '@/components/settings/connectedServices/setup/ConnectedServiceSetupModal';
import { isOpenedManagedMachinePresetV1, prepareManagedMachineResizeInputForSnapshot, readManagedMachinePresetImageRevision, readManagedMachineIncludedHours } from '@/sync/ops/machines/machinePresetCollectionClient';
import { isMachineImageOlderThanPreset, readPresetPreparedSummary } from './presetPreparationPresentation';
import { useMachinePresets } from './useMachinePresets';
import { useRemoteHostCatalogSnapshot } from '@/sync/store/settings/remoteHostCatalogSnapshot';
import { useCurrentUiContextLocalCommands } from '@/components/appShell/currentUiContext/CurrentUiContextCommands';

type Execute = FrontDoorActionExecute;
type ManagedSectionActionId = ManagedMachineActionIdV1 | 'machines.managed.bootstrap.respond';
type SectionProps = Readonly<{
    machine: ManagedMachineReadSnapshotV1;
    serverId: string;
    binding?: ServerCredentialAccountScopeBinding;
    current: boolean;
    executeAction: Execute;
    onChanged: () => void;
    /** The created-machine list could not be re-read; the state row's freshness says so with Retry. */
    staleRead?: Readonly<{ retry: () => void }>;
    onDenied: (code: string) => void;
}>;
type FullSectionProps = Omit<SectionProps, 'machine'> & Readonly<{ machine: ManagedMachineFullV1 }>;

/**
 * One mounted detail consumer for pre-enrollment and ordinary enrolled Machine pages (lab `m-detail`):
 * what blocks use, the creation scope rule, the live Keep it and the controller on the left, the
 * immutable receipt (what it was made with) beside them with native controls at its foot. A phone reads the same
 * sections with Keep it as a summary row, then the receipt.
 */
const PENDING_READ = Object.freeze({ kind: 'loading' } as const);

/** The managing computer's name: `null` while reading it, `undefined` when the settled list has no name. */
function controllerNameOrPending(controller: Parameters<typeof getMachineDisplayName>[0], list: Parameters<typeof getMachineDisplayName>[1] | null): string | null | undefined {
    if (controller ? isMachineDisplayHydrating(controller) : !list) return null;
    return getMachineDisplayName(controller, list ?? []) ?? undefined;
}

function controllerRequired(name: string | null | undefined): string {
    return name == null ? t('managedMachines.controller.requiredUnnamed') : t('managedMachines.controller.required', { controller: name });
}

export function ManagedMachineSections(props: SectionProps) {
    if (isManagedOpaquePresetMachineV1(props.machine)) return <SurfaceStateCard
        testID="managed-machine.private-content-state" kind="unavailable" title={t('managedMachines.detail.loadFailed')}
        diagnosticCode="content_unavailable" action={{ label: t('common.retry'), onPress: props.onChanged }} />;
    return <ManagedMachineFullSections {...props} machine={props.machine} />;
}

export function ManagedMachineResizeResult({ output }: Readonly<{ output: ManagedMachineActionOutputV1<'machines.managed.resize'> }>) {
    const diagnosticCode = 'code' in output.result ? output.result.code : undefined;
    return <SurfaceStateCard size="line" testID="managed-machine.resize-result"
        kind={output.result.kind === 'confirmed' ? 'success' : 'warning'}
        title={output.result.kind === 'confirmed' ? t('managedMachines.resize.confirmed')
            : output.result.kind === 'unsupported' ? t('managedMachines.resize.unsupported')
                : output.result.kind === 'unknown' ? t('managedMachines.resize.unknown')
                    : diagnosticCode === undefined ? t('common.unavailable') : describeManagedActionFailureDiagnostic(diagnosticCode)}
        diagnosticCode={diagnosticCode} />;
}

function ManagedMachineFullSections(props: FullSectionProps) {
    const { machine, binding } = props;
    const confirmSignIn = React.useCallback(async (target: InboxMachineSignInTarget) => binding
        ? openInboxMachineSignInTarget({ target, binding })
        : { ok: false as const, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed' }, [binding]);
    const canReadGuestLogs = binding?.accountId === machine.custodianAccountId;
    // The managing computer carries the command. One the Home made has none; its page offers the terminal while it is online.
    const canRunGuestCommand = binding !== undefined && machine.archivedAt === undefined && machine.controller !== undefined
        && (canReadGuestLogs || machine.guestActivityRole === 'manage');
    const { theme } = useUnistyles();
    const router = useRouter();
    const layout = useHappierCollectionLayout();
    const compact = useDeviceType() === 'phone' || layout?.mode === 'stacked';
    const controller = useServerScopedMachine(props.serverId, machine.controller?.machineId ?? '');
    const enrolledMachine = useServerScopedMachine(props.serverId, machine.enrolledMachineId ?? '');
    const controllerMachines = useMachineListForServer(props.serverId);
    const presenceNowMs = useMachinePresenceNowMs(controllerMachines ?? []);
    useMachineReachabilityRevision(binding?.scope != null, binding?.scope ?? undefined);
    const controllerMachinesRef = React.useRef(controllerMachines);
    controllerMachinesRef.current = controllerMachines;
    // Until the machine list has read the controller's name it is pending (`null`): rows hold their place and
    // sentences that would name it say "the computer that manages it", never "Loading…" or "Unknown".
    const controllerName = controllerNameOrPending(controller, controllerMachines);
    // The page's name for this resource: its enrolled Machine's, else what Create was given.
    const machineName = React.useMemo(() => {
        const named = enrolledMachine && { ...enrolledMachine, managedName: machine.launch.name };
        return readDisplayedMachineName(named, controllerMachines?.map(row => named && row.id === named.id ? named : row)) ?? machine.launch.name;
    }, [enrolledMachine, controllerMachines, machine.launch.name]);
    const credentialTargets = React.useMemo(() => managedCredentialReceiptTargets(machine.launch), [machine.launch]);
    const credentialPresentation = useQualifiedConnectedAccountTargetPresentations({
        binding: props.binding ?? null, targets: credentialTargets,
    });
    const reachabilityScope = props.binding?.isCurrent() ? props.binding.scope : null;
    const controllerPresence = controller ? describeMachinePresenceLine(controller, presenceNowMs,
        projectMachineManagedPresence(controller, null, controllerName ?? null), reachabilityScope) : null;
    const enrolledPresence = enrolledMachine ? describeMachinePresenceLine(enrolledMachine, presenceNowMs,
        projectMachineManagedPresence(enrolledMachine, null, machineName), reachabilityScope) : null;
    // Whoever can't see the managing computer has the Home's own answer on the created computer's row.
    const wakeAvailability = (controller ? undefined : enrolledMachine?.managedInputRuntime?.newSessionWake)
        ?? resolveManagedWakeAvailability(machine.controller, controller && controllerPresence
        ? { ...controller, online: controllerPresence.online } : undefined);
    const requiredController = machine.controller && controller?.installationId === machine.controller.installationId ? controller : null;
    const provisionerPresentation = useManagedProvisionerPresentation({ serverId: props.serverId, controller: machine.controller,
        accountScope: reachabilityScope, provider: machine.launch.provider, schemaVersion: machine.launch.schemaVersion, purpose: 'picker' });
    // A machine on one of this person's saved SSH hosts: the saved host already says how to reach it.
    const sshHostIdPath = provisionerPresentation.descriptor?.workspaceAttachment?.bootstrapCredential?.remoteHostIdPath;
    const sshHostId = sshHostIdPath ? readInputPath(machine.launch.choices, sshHostIdPath) : undefined;
    const ssh = useRemoteHostCatalogSnapshot(sshHostId ? reachabilityScope : null)?.data?.find(host => host.id === sshHostId)?.ssh;
    const sshCommand = ssh ? `ssh ${ssh.port ? `-p ${ssh.port} ` : ''}${ssh.target}` : null;
    // The controller is a machine of yours: it keeps the device glyph, never the provider's mark.
    const machineMark = <Icon name="desktop" />;
    const [pending, setPending] = React.useState<ManagedSectionActionId | null>(null);
    const pendingRef = React.useRef(false);
    const submittedDeleteApprovalIdRef = React.useRef<string | null>(null);
    const [failure, setFailure] = React.useState<Readonly<{ diagnostic: string; reason?: string; placement?: 'recovery' | 'check'; mayRunAtProvider?: boolean }> | null>(null);
    const error = failure?.diagnostic ?? null;
    const setError = React.useCallback((diagnostic: string | null, reason?: string, placement?: 'recovery' | 'check', mayRunAtProvider?: boolean) =>
        setFailure(diagnostic === null ? null : { diagnostic, reason, placement, mayRunAtProvider }), []);
    const [resizeReview, setResizeReview] = React.useState<Readonly<{
        snapshot: ManagedMachineFullV1;
        observation: ManagedMachineFullV1['observation'];
    }> | null>(null);
    const [resizeResult, setResizeResult] = React.useState<ManagedMachineActionOutputV1<'machines.managed.resize'> | null>(null);
    const [guestDiagnostics, setGuestDiagnostics] = React.useState<ManagedGuestDiagnosticsV1 | null>(null);
    const [proposedPolicy, setProposedPolicy] = React.useState<MachineRetentionPolicyV1 | null>(null);
    // The exact submitted review remains cancelable while its durable native Ask is pending.
    const submittedPolicyRef = React.useRef<MachineRetentionPolicyV1 | null>(null);
    const keepSheetRef = React.useRef<string | null>(null);
    const closeKeepSheet = React.useCallback(() => {
        const id = keepSheetRef.current;
        keepSheetRef.current = null;
        if (id) Modal.hide(id);
    }, []);
    const [deleteReview, setDeleteReview] = React.useState<Readonly<{ key: string; review: ManagedMachineDeleteReview;
        answers: ReturnType<typeof readManagedMachineDeleteSubject> }> | null>(null);
    const [deleteCompletion, setDeleteCompletion] = React.useState<Readonly<{
        key: string;
        warning: NonNullable<ReturnType<typeof presentManagedDeleteWarning>>;
    }> | null>(null);
    const [rebuildReview, setRebuildReview] = React.useState<Readonly<{ key: string; review: DevcontainerEffectReviewV1 }> | null>(null);
    const [moveReview, setMoveReview] = React.useState<Readonly<{ key: string; checked: ReadonlyMap<string, ManagedMachineMoveCandidate> }> | null>(null);
    const [moveCheckingId, setMoveCheckingId] = React.useState<string | null>(null);
    const moveCheckingRef = React.useRef(false);
    const [removeReviewKey, setRemoveReviewKey] = React.useState<string | null>(null);
    const deleteCompletionKey = JSON.stringify([props.serverId, props.binding?.accountId, machine.id]);
    const reviewKey = JSON.stringify([props.serverId, props.binding?.accountId, props.binding?.revision,
        machine.id, machine.intentRevision, machine.controller, machine.resource]);
    // Delete is about the computer, whatever its own work changes on the row meanwhile, until it joins.
    const deleteReviewKeyOf = (row: ManagedMachineReadSnapshotV1) => JSON.stringify([props.serverId, props.binding?.accountId, props.binding?.revision,
        row.id, row.enrolledMachineId]);
    const currentDeleteReview = deleteReview?.key === deleteReviewKeyOf(machine) ? deleteReview : null;
    const rebuildReviewKey = JSON.stringify([reviewKey, machine.launch]);
    const currentRebuildReview = rebuildReview?.key === rebuildReviewKey ? rebuildReview.review : null;
    const reviewedDependencies = currentDeleteReview?.review.census;
    // Delete… sits in the receipt and its review opens right under it; on a phone it is brought into view if needed.
    const deleteReviewRef = useRevealSelectedRow<View>(reviewedDependencies ? 'delete' : null, true);
    const interestRef = React.useRef<AbortController | null>(null);
    React.useEffect(() => {
        const interest = new AbortController();
        interestRef.current = interest;
        pendingRef.current = false;
        submittedDeleteApprovalIdRef.current = null;
        setPending(null);
        setError(null);
        setGuestDiagnostics(null);
        setProposedPolicy(null);
        submittedPolicyRef.current = null;
        setDeleteReview(null);
        setResizeReview(null);
        setResizeResult(null);
        setRebuildReview(null);
        setMoveReview(null);
        setRemoveReviewKey(null);
        moveCheckingRef.current = false;
        setMoveCheckingId(null);
        const retirement = props.binding?.onRetire(() => {
            interest.abort();
            setGuestDiagnostics(null);
            submittedPolicyRef.current = null;
            setProposedPolicy(null);
            setRebuildReview(null);
            closeKeepSheet();
        });
        return () => {
            interest.abort();
            submittedPolicyRef.current = null;
            closeKeepSheet();
            retirement?.dispose();
            if (interestRef.current === interest) interestRef.current = null;
        };
    }, [props.binding, machine.id, closeKeepSheet]);
    const approval = useActionApprovalContinuation({
        scopeKey: JSON.stringify([props.serverId, props.binding?.accountId, props.binding?.revision, machine.id]),
        serverId: props.serverId, onExecuted: () => {
            // Captured continuations consume their own results. Native writes
            // invalidate in complete; a safe read must not restart itself.
        },
    });
    const { startId: startApprovalId, deleteId: storedDeleteApprovalId } = useOpenManagedMachineApprovalIds(
        props.serverId, { homeId: machine.homeId, managedId: machine.id }, true);
    const approvalPresentation = projectManagedMachineApproval({ approvalId: approval.approvalId,
        submittedDeleteApprovalId: submittedDeleteApprovalIdRef.current, storedDeleteApprovalId });
    const pendingDeleteApprovalId = approvalPresentation?.kind === 'delete' ? approvalPresentation.artifactId : null;
    const openApproval = (artifactId: string) => router.push(
        `/inbox/approvals/${encodeURIComponent(artifactId)}?serverId=${encodeURIComponent(props.serverId)}` as never);
    const approvalAction = pendingDeleteApprovalId
        ? { label: t('approvals.review'), onPress: () => openApproval(pendingDeleteApprovalId) }
        : approvalPresentation?.kind === 'generic' && approvalPresentation.artifactId !== startApprovalId
            ? { label: t('approvals.details'), onPress: () => openApproval(approvalPresentation.artifactId) }
            : null;
    useCurrentUiContextLocalCommands(approvalAction && pendingDeleteApprovalId
        ? [{ key: 'managed-machine.approval', title: approvalAction.label, invoke: approvalAction.onPress }]
        : []);
    const approvalRequestRef = React.useRef(approval.requestApproval);
    approvalRequestRef.current = approval.requestApproval;
    const [policyRead, setPolicyRead] = React.useState<Awaited<ReturnType<typeof readManagedMachinePolicyParent>>
        | Readonly<{ kind: 'pending' }> | null>(null);
    const policyParent = policyRead?.kind === 'ready' ? policyRead.parent : null;
    const policyFailure = policyRead?.kind === 'failed' ? policyRead : null;
    const [parentReadRevision, refreshPolicyParent] = React.useReducer(value => value + 1, 0);
    const parentReadIdentityRef = React.useRef<string | null>(null);
    const [inspectPurpose, setInspectPurpose] = React.useState<'check' | 'logs'>('check');
    const policyController = !machine.controller ? undefined : requiredController && controllerPresence?.online ? machine.controller
        : controllerMachines?.map(row => currentManagedMoveController(row, machine.custodianAccountId, reachabilityScope)).find(row => row !== null)
            ?? (requiredController ? machine.controller : null);
    const parentReadKey = JSON.stringify([machine.homeId, machine.id, policyController, machine.launch.provider,
        machine.launch.schemaVersion, machine.launch.credentials, machine.preset?.id]);
    const parentControllerAvailable = !machine.controller || policyController !== null;
    React.useEffect(() => {
        const binding = props.binding;
        // A re-read of the same parent (after Check now or another completed Action) keeps the last answer until it
        // settles, so Keep it never drops to "Checking choices…"; a different resource, controller or account starts over.
        const readIdentity = JSON.stringify([parentReadKey, binding?.accountId ?? null, parentControllerAvailable]);
        const rereading = parentReadIdentityRef.current === readIdentity;
        parentReadIdentityRef.current = readIdentity;
        if (!binding?.isCurrent()) { setPolicyRead(null); return; }
        if (!parentControllerAvailable) {
            setPolicyRead({ kind: 'failed', code: 'controller_unavailable' });
            return;
        }
        setPolicyRead(current => rereading && current?.kind === 'ready' ? current : { kind: 'pending' });
        // Inventory revalidation flips `current` on every Home change; the read is keyed on the resource and its controller.
        const abort = new AbortController();
        const retirement = binding.onRetire(() => { abort.abort(); setPolicyRead(null); });
        void readManagedMachinePolicyParent({ machine, controller: policyController ?? undefined, binding, signal: abort.signal,
            descriptor: provisionerPresentation.descriptor,
            onApprovalPending: registration => approvalRequestRef.current(registration) }).then(result => {
            if (abort.signal.aborted || !binding.isCurrent()) return;
            // An equal re-read keeps the settled parent, so nothing that reads it re-renders.
            setPolicyRead(current => result.kind === 'ready' && current?.kind === 'ready'
                && sameStrictJsonValue(current.parent, result.parent) ? current : result);
        }).catch(() => {
            if (!abort.signal.aborted) setPolicyRead({ kind: 'failed', code: 'managed_parent_unavailable' });
        });
        return () => { abort.abort(); retirement.dispose(); };
    }, [props.binding, parentControllerAvailable, parentReadKey, parentReadRevision, provisionerPresentation.descriptor]);
    const policy = proposedPolicy ?? machine;
    // Happier only works on a computer made elsewhere: its Home refuses to delete or rebuild it or to change its Keep, whatever its provider can do.
    const attached = machine.workspaceAttachment !== undefined;
    // A provider that doesn't answer never takes controls off a computer it made: its own description still says what it can do.
    const capabilities = policyParent?.capabilities ?? machine.reviewedFacts?.retentionCapabilities ?? provisionerPresentation.descriptor?.retention;
    const supportedIntents = (capabilities?.supportedIntents ?? [])
        .filter(intent => !attached || intent !== 'delete' && intent !== 'rebuild');
    const canManage = canPresentManagedMachineControl(props.binding?.accountId, machine, requiredController);
    const mayStart = canStartManagedMachine(props.binding?.accountId, machine, requiredController);
    const creatorScoped = isManagedMachineEnrollmentRequester(machine, props.binding?.accountId);
    // The installation that managed it is gone: the computer left the Account, or Happier was installed again on it.
    // Nothing it is asked reaches the machine, so its controls say why instead of sending a request nobody can run.
    const controllerGone = Boolean(machine.controller) && !creatorScoped && requiredController === null && controllerName !== null;
    // Whoever created it from another person's preset can't see that person's machine: it is private, not offline.
    const othersController = Boolean(machine.controller) && creatorScoped && requiredController === null && controllerName === undefined;
    const settled = props.current && props.binding?.isCurrent() === true && machine.archivedAt === undefined
        && pending === null && !approval.approvalPending;
    const canMutate = settled && canManage;
    // Home admits Delete for the member who created this resource as well as for Manage
    // (requireManagedCreationAccessInTx); power, resize, Archive and moves stay with Manage.
    // Archived or not, an ended computer whose access was never ended keeps its Delete.
    const ended = managedCreationState(machine);
    const deletesEnded = ended.kind === 'absent' && ended.deletable === true;
    const canDelete = props.current && props.binding?.isCurrent() === true && (machine.archivedAt === undefined || deletesEnded)
        && !attached && (canManage || creatorScoped) && pending === null && !approval.approvalPending;
    const canPresentCreationRecovery = props.current && props.binding?.isCurrent() === true && machine.archivedAt === undefined
        && machine.creationState === 'active' && (canManage || creatorScoped);
    const canRecoverCreation = canPresentCreationRecovery && pending === null && !approval.approvalPending;
    const bound = machine.allocation === 'bound' && Boolean(machine.resource);
    const operation = useManagedMachineActionOperation({ serverId: props.serverId, accountId: props.binding?.accountId ?? null,
        homeId: machine.homeId, machineId: machine.controller?.machineId ?? '', managedId: machine.id, enrolledMachineId: machine.enrolledMachineId, managedMachine: machine });
    const operationDeleteWarning = operation?.snapshot.actionId === MANAGED_DELETE_ACTION_ID_V1 && operation.snapshot.state === 'succeeded'
        ? presentManagedDeleteWarning(operation.snapshot.result) : null;
    const deleteWarning = props.binding?.isCurrent()
        ? operationDeleteWarning ?? (deleteCompletion?.key === deleteCompletionKey ? deleteCompletion.warning : null)
        : null;
    // A fresh guest heartbeat can supersede a failed creation receipt. Healthy
    // receipts do not display or depend on the guest's exact timestamp.
    const enrolledActivity = useMachineActivity(operation?.snapshot.state === 'failed' ? enrolledMachine : null);
    const [operationReadRevision, refreshOperation] = React.useReducer(value => value + 1, 0);
    const operationRefreshThroughAction = React.useRef(false);
    const fullAccessOperationId = React.useRef<string | null>(null);
    const currentControllerAvailable = requiredController !== null;
    useManagedMachineOperationRead({ machine, serverId: props.serverId, binding: props.binding, current: props.current,
        controllerAvailable: currentControllerAvailable, executeAction: props.executeAction,
        respond: async answer => { await run('machines.managed.bootstrap.respond', answer); },
        revision: operationReadRevision, throughAction: operationRefreshThroughAction, fullAccessOperationId });

    const withActionDispatch = (executeAction: Execute['confirmed']) => async (actionId: ManagedSectionActionId, input: unknown, onSucceeded?: (result: unknown) => void,
        onFailed?: () => void): Promise<boolean> => {
        const binding = props.binding;
        const interest = interestRef.current;
        if (!binding?.isCurrent() || !props.current || pendingRef.current || !interest || interest.signal.aborted
            || (actionId !== 'machines.managed.inspect' && !canManage && !(mayStart && actionId === 'machines.managed.power.set')
                && !(creatorScoped && isManagedCreatorActionIdV1(actionId)))) return false;
        pendingRef.current = true;
        setPending(actionId);
        setError(null);
        let awaitingApproval = false;
        const release = () => {
            if (!binding.isCurrent() || interest.signal.aborted) return;
            pendingRef.current = false;
            setPending(null);
        };
        const fail = (code: string, failure?: Pick<ActionExecuteFailure, 'details' | 'requestId' | 'failureCause'>) => {
            if (!binding.isCurrent() || interest.signal.aborted) return;
            // Nothing failed: Home leaves this sign-in to the person, and the question below asks them.
            if (code === 'present_user_required' && input && typeof input === 'object' && 'unattended' in input && input.unattended) { release(); return; }
            const placement = actionId === 'machines.setup.apply' || actionId === 'machines.managed.setup.skip'
                || actionId === MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1 ? 'recovery'
                : actionId === 'machines.managed.inspect' && !(input && typeof input === 'object' && 'includeGuestDiagnostics' in input && input.includeGuestDiagnostics)
                    ? 'check' : undefined;
            setError(describeManagedActionFailureDiagnostic(code, failure?.details, failure?.requestId, failure?.failureCause),
                (actionId === 'machines.managed.bootstrap.respond' ? describeMachineSignInRefusal(code) : null) ?? (code === 'computer_key_unavailable' ? describeManagedComputerKeyUnavailable(machine, providerName) : resolveActionExecutionFailureMessage({ ok: false, errorCode: code, details: failure?.details, failureCause: failure?.failureCause },
                    // Everything but Setup is carried by the managing computer: a refusal for one that's away names it.
                    t('common.requestFailed'), { closedCodesOnly: true, machine: { displayName: actionId === 'machines.setup.apply' ? machineName : controllerName }, ...(actionId === 'machines.setup.apply'
                        ? { targetUnavailableMessage: t('errors.machineNotAnsweringNamed', { machine: machineName }) } : {}) })) ?? undefined,
                placement,
                // Its managing computer is away, so nothing reached the provider and the computer may run on there.
                canManage && machine.controller !== undefined && readMachineAvailabilityReason(failure?.details) === 'machine_offline'
                    && (actionId === MANAGED_DELETE_ACTION_ID_V1
                        || actionId === 'machines.managed.power.set' && (input as { intent?: unknown }).intent === 'stop')
                    && billing?.location === 'cloud' && !isManagedMachineResourceAbsent(machine)
                    && machine.observation?.power !== 'stopped' && machine.observation?.power !== 'suspended');
            onFailed?.();
            if (code === 'intent_changed') props.onChanged();
            // The native owner can complete the controller CAS before its
            // linked FIN update fails. Re-read Home authority; never apply
            // the diagnostic's machine snapshot or replay the Move.
            if (actionId === 'machines.managed.controller.update' && code === 'managed_binding_move_incomplete') {
                publishHomeAccountChange(props.serverId);
            }
            if (code === 'permission_denied' || code === 'not_authenticated' || code === 'action_account_scope_changed') props.onDenied(code);
            release();
        };
        const complete = (result: unknown) => {
            if (!binding.isCurrent() || interest.signal.aborted) return false;
            if (result && typeof result === 'object' && 'kind' in result
                && (result.kind === 'conflict' || result.kind === 'refused')) {
                fail(result.kind === 'conflict' ? 'intent_changed'
                    : 'code' in result && typeof result.code === 'string' ? result.code : 'managed_request_failed');
                return false;
            }
            if (actionId === MANAGED_DELETE_ACTION_ID_V1) {
                const warning = presentManagedDeleteWarning(result);
                if (warning) setDeleteCompletion({ key: deleteCompletionKey, warning });
            }
            onSucceeded?.(result);
            if (actionId !== 'machines.managed.references.get') {
                publishHomeAccountChange(props.serverId, [machine.id], {
                    changeKinds: ['account'],
                    accountSettingsAffects: false,
                    profileCatalogAffects: false,
                    publicProfileAffects: false,
                    machineResourcesAffect: false,
                    managedMachineInventoryAffect: true,
                    managedMachineChangedIds: [machine.id],
                });
                operationRefreshThroughAction.current = true;
                refreshOperation();
                refreshPolicyParent();
            }
            release();
            return true;
        };
        let actionInput = input;
        try {
            const context = { surface: 'ui' as const, serverId: props.serverId,
                expectedAccountId: binding.accountId, signal: interest.signal };
            if (actionId === 'machines.setup.apply') {
                if (!machine.preset || !machine.machineSetup || !machine.enrolledMachineId) {
                    fail('managed_response_invalid');
                    return false;
                }
                const prepared = await prepareMachineSetupPresetApplyInput({ executeAction: props.executeAction, context,
                    homeId: machine.homeId, machineId: machine.enrolledMachineId,
                    preset: { ...machine.preset, setup: machine.machineSetup.setup },
                    isCurrent: () => binding.isCurrent() && !interest.signal.aborted,
                });
                if (!binding.isCurrent() || interest.signal.aborted) return false;
                if (!prepared) return false;
                if (!prepared.ok) {
                    fail(homeDomainFailureCode(homeDomainFailureFromActionFailure(prepared, 'machines.setup.plan')), prepared);
                    return false;
                }
                actionInput = prepared.input;
            }
            const result = await executeAction(actionId, actionInput, context);
            if (!binding.isCurrent() || interest.signal.aborted) return false;
            const observed = actionId === 'machines.managed.retention.update'
                ? await resumeActionExecutionResult({ result, actionId, actionInput, scope: binding.scope,
                    signal: interest.signal, onApprovalPending: registration => {
                        awaitingApproval = true;
                        approval.requestApproval(registration);
                    } }) : result;
            const outcome = observeHomeActionOutcome<unknown, ManagedSectionActionId>({
                result: observed, actionId, actionInput, scope: binding.scope, signal: interest.signal,
                onSucceeded: value => { complete(value); }, onFailed: fail,
            });
            if (outcome.kind === 'failed') {
                fail(homeDomainFailureCode(outcome.failure), observed.ok ? undefined : observed);
                return false;
            }
            if (outcome.kind === 'approval_pending') {
                awaitingApproval = true;
                if (actionId === 'machines.managed.delete') submittedDeleteApprovalIdRef.current = outcome.approval.artifactId;
                approval.requestApproval(outcome.approval);
                if (shouldReleaseManagedMachinePendingOnApproval(actionId)) release();
                return false;
            }
            return complete(outcome.result);
        } catch (error) {
            fail(readActionErrorCodeV1(error) ?? 'managed_request_failed',
                { failureCause: projectActionFailureCauseV1(error),
                    ...(error && typeof error === 'object' && 'details' in error ? { details: error.details } : {}) });
            return false;
        } finally {
            if (!awaitingApproval) release();
        }
    };
    const run = withActionDispatch(props.executeAction);
    const runConfirmed = withActionDispatch(props.executeAction.confirmed);
    const target = { homeId: machine.homeId, managedId: machine.id };
    const recoveryConsoleUrl = machine.recovery?.consoleUrl;
    const canRemove = canMutate && machine.archivedAt === undefined;
    const reviewRemoval = () => { if (canRemove) setRemoveReviewKey(reviewKey); };
    // The saved admission can offer Move while the old controller is offline;
    // the destination catalog/check still decides actual reachability.
    const billing = policyParent?.billing ?? machine.reviewedFacts?.billing ?? provisionerPresentation.descriptor?.billing;
    // Paid from included hours, the Home made it with an account of its own: the provider's prices and bill are not this
    // person's, and the size, a rebuild or another managing computer are not theirs to change.
    const includedHours = readManagedMachineIncludedHours(machine);
    const cloudComputerOffer = useCloudComputerOffer(props.binding ?? null, { enabled: includedHours?.kind === 'home' && machine.archivedAt === undefined,
        readAgainOn: `${machine.observation?.power}:${machine.startRefusal}` });
    const hoursHeld = useCloudComputerHoldsHours(props.serverId, props.binding?.accountId, includedHours?.kind === 'home' && machine.archivedAt === undefined ? includedHours : null);
    const movable = !includedHours && billing?.location === 'cloud' && Boolean(machine.launch.credentials?.length);
    const canMove = canMutate && movable;
    const controllerReinstalled = controllerGone && Boolean(controller?.installationId);
    const controllerReason = controllerReinstalled && controllerName
        ? t(movable ? 'managedMachines.controller.reinstalledMovable' : 'managedMachines.controller.reinstalledLocal', { controller: controllerName })
        : othersController ? t('managedMachines.controller.othersMachineDetail') : controllerRequired(controllerName);
    const reviewMove = () => {
        if (!canMove || moveCheckingRef.current) return;
        setError(null);
        setMoveReview({ key: reviewKey, checked: new Map() });
    };
    const getMoveDestination = (id: string) => currentManagedMoveDestination(
        controllerMachinesRef.current?.find(row => row.id === id), machine, binding?.isCurrent() ? binding.scope : null);
    const checkMoveDestination = async (id: string) => {
        const binding = props.binding;
        const interest = interestRef.current;
        if (!canMove || moveReview?.key !== reviewKey || !binding?.isCurrent() || !interest || interest.signal.aborted
            || pendingRef.current || moveCheckingRef.current) return;
        const controller = getMoveDestination(id);
        if (!controller) return;
        moveCheckingRef.current = true;
        setMoveCheckingId(id);
        setError(null);
        try {
            const candidate = await readManagedMachineMoveCandidate({ machine, controller, binding, signal: interest.signal,
                onApprovalPending: registration => approvalRequestRef.current(registration) });
            if (!binding.isCurrent() || interest.signal.aborted) return;
            setMoveReview(review => review?.key === reviewKey
                ? { ...review, checked: new Map(review.checked).set(id, candidate) } : review);
        } catch {
            if (binding.isCurrent() && !interest.signal.aborted) setError('managed_request_failed');
        } finally {
            if (binding.isCurrent() && !interest.signal.aborted) { moveCheckingRef.current = false; setMoveCheckingId(null); }
        }
    };
    const moveController = (id: string) => {
        if (!canMove || moveReview?.key !== reviewKey || moveCheckingRef.current) return;
        const candidate = moveReview.checked.get(id);
        const controller = getMoveDestination(id);
        if (!candidate?.reachable || !controller || !sameStrictJsonValue(controller, candidate.controller)) return;
        fireAndForget(runConfirmed('machines.managed.controller.update', { ...target, expectedIntentRevision: machine.intentRevision,
            controller, reviewedPendingEffects: true }), { tag: 'ManagedMachineSections.move' });
    };
    // One Action serves Check now and Read log; the purpose says which button shows the work.
    const inspect = (onInspected?: (machine: ManagedMachineReadSnapshotV1) => void) => {
        setInspectPurpose('check');
        fireAndForget(run('machines.managed.inspect', target, onInspected ? result => {
            onInspected(ManagedMachineActionOutputSchemasV1['machines.managed.inspect'].parse(result).machine);
        } : undefined), { tag: 'ManagedMachineSections.inspect' });
    };
    const reviewResize = () => {
        if (!canMutate) return;
        setResizeResult(null);
        // Check now refreshes pre-resize observations too; an old launch is never labelled as current size.
        setResizeReview({ snapshot: machine, observation: undefined });
        inspect(inspected => {
            if (isManagedOpaquePresetMachineV1(inspected)) return;
            setResizeReview(review => review ? { ...review, observation: inspected.observation } : null);
        });
    };
    const readGuestLogs = () => { setInspectPurpose('logs'); fireAndForget(run('machines.managed.inspect', { ...target, includeGuestDiagnostics: true }, result => {
        const inspected = ManagedMachineActionOutputSchemasV1['machines.managed.inspect'].parse(result);
        setGuestDiagnostics(inspected.guestDiagnostics ?? { status: 'unavailable', code: 'provider_unavailable' });
    }), { tag: 'ManagedMachineSections.readGuestLogs' }); };
    const reviewDependencies = (row: ManagedMachineReadSnapshotV1 = machine) => {
        if (pendingDeleteApprovalId) { openApproval(pendingDeleteApprovalId); return; }
        if (!canDelete) return;
        setDeleteReview(null);
        fireAndForget(run('machines.managed.references.get', target, result => {
            const review = qualifyManagedMachineDeleteReview(row, result);
            if (!review || !props.binding?.scope) { setError('managed_response_invalid'); return; }
            setDeleteReview({ key: deleteReviewKeyOf(row), review, answers: readManagedMachineDeleteSubject(props.binding.scope, row) });
        }), { tag: 'ManagedMachineSections.dependencies' });
    };
    const deleteReviewed = async () => {
        const scope = props.binding?.scope;
        if (!canDelete || !currentDeleteReview || !scope) return;
        let asks: ManagedMachineReadSnapshotV1 | undefined;
        const sendDelete: Execute['confirmed'] = async (_actionId, _input, context) => {
            const sent = await sendAnsweredManagedMachineDelete({ scope, answered: currentDeleteReview.answers, machine,
                read: () => readManagedMachineCreation(props.executeAction, target, { surface: 'ui', serverId: props.serverId,
                    expectedAccountId: scope.accountId, signal: context?.signal }).catch(error => {
                    if (error instanceof ManagedMachineReadError) return null;
                    throw error;
                }),
                send: async (row, actionRequestId) => {
                    const value = await props.executeAction.confirmed('machines.managed.delete', buildManagedMachineDeleteInput(row), { ...context, actionRequestId,
                        reviewedMachineReferences: currentDeleteReview.review.census, reviewedManagedMachine: row });
                    return { value, refusal: value.ok ? readManagedMachineDeleteRefusal(value.result)
                        : homeDomainFailureCode(homeDomainFailureFromActionFailure(value)) };
                } });
            if (sent.kind === 'sent') return sent.value;
            if (sent.kind === 'gone') return { ok: true, result: null };
            asks = sent.machine;
            return { ok: false, errorCode: 'intent_changed', error: 'intent_changed' };
        };
        await withActionDispatch(sendDelete)('machines.managed.delete', buildManagedMachineDeleteInput(machine));
        // It joined, or got a Session, since the yes: what goes now is shown before the next one.
        if (asks) reviewDependencies(asks);
    };
    const changePolicy = async (next: MachineRetentionPolicyV1) => {
        if (!canMutate || !policyParent) return false;
        if (sameStrictJsonValue(next, { retention: machine.retention, wakeOnAcceptedMessage: machine.wakeOnAcceptedMessage })) {
            submittedPolicyRef.current = null;
            setProposedPolicy(null);
            return true;
        }
        submittedPolicyRef.current = next;
        return run('machines.managed.retention.update', { ...target, expectedIntentRevision: machine.intentRevision,
            retention: next.retention, wakeOnAcceptedMessage: next.wakeOnAcceptedMessage },
            () => {
                if (submittedPolicyRef.current !== next) return;
                submittedPolicyRef.current = null;
                setProposedPolicy(current => current === next || current === proposedPolicy ? null : current);
            }, () => { if (submittedPolicyRef.current === next) setProposedPolicy(next); });
    };
    const resetPolicy = async (): Promise<boolean> => {
        const binding = props.binding;
        const interest = interestRef.current;
        if (!canMutate || !binding?.isCurrent() || !interest || interest.signal.aborted || pendingRef.current) return false;
        const submittedPolicy = submittedPolicyRef.current;
        pendingRef.current = true;
        setPending('machines.managed.retention.update');
        setError(null);
        let dispatched = false;
        try {
            const result = await readManagedMachinePolicyParent({ machine, binding, signal: interest.signal,
                descriptor: provisionerPresentation.descriptor,
                onApprovalPending: registration => approvalRequestRef.current(registration) });
            if (!binding.isCurrent() || interest.signal.aborted) return false;
            setPolicyRead(result);
            if (result.kind === 'failed') return false;
            // Reset is a concrete, newly reviewed live-policy Action, never a receipt rewrite.
            pendingRef.current = false;
            setPending(null);
            dispatched = true;
            return await run('machines.managed.retention.update', { ...target, expectedIntentRevision: machine.intentRevision,
                retention: result.parent.policy.retention, wakeOnAcceptedMessage: result.parent.policy.wakeOnAcceptedMessage },
                () => {
                    if (submittedPolicyRef.current === submittedPolicy) submittedPolicyRef.current = null;
                    setProposedPolicy(current => current === proposedPolicy ? null : current);
                });
        } catch {
            if (binding.isCurrent() && !interest.signal.aborted) {
                setPolicyRead({ kind: 'failed', code: 'managed_parent_unavailable' });
            }
            return false;
        } finally {
            if (!dispatched && binding.isCurrent() && !interest.signal.aborted) {
                pendingRef.current = false;
                setPending(null);
            }
        }
    };
    // Not found with the current connection is no end: it may run on in another account.
    const resourceConfirmedAbsent = isManagedMachineResourceAbsent(machine) && !isManagedMachineNotFound(machine);
    const resourceGone = isManagedMachineResourceAbsent(machine) || machine.observation?.storage === 'lost';
    const canRebuild = canMutate && bound && machine.creationState === 'active' && !resourceGone
        && requiredController !== null && controllerPresence?.online === true && supportedIntents.includes('rebuild');
    const reviewRebuild = () => fireAndForget((async () => {
        const binding = props.binding;
        const interest = interestRef.current;
        if (!canRebuild || !binding?.isCurrent() || !interest || interest.signal.aborted || pendingRef.current) return;
        pendingRef.current = true;
        setPending('machines.provisioners.options');
        setRebuildReview(null);
        setError(null);
        try {
            const result = await readManagedMachineRebuildReview({ machine, binding, signal: interest.signal,
                onApprovalPending: registration => approvalRequestRef.current(registration) });
            if (!binding.isCurrent() || interest.signal.aborted) return;
            if (result.kind === 'failed') setError(result.code);
            else setRebuildReview({ key: rebuildReviewKey, review: result.review });
        } catch {
            if (binding.isCurrent() && !interest.signal.aborted) setError('managed_parent_unavailable');
        } finally {
            if (binding.isCurrent() && !interest.signal.aborted) { pendingRef.current = false; setPending(null); }
        }
    })(), { tag: 'ManagedMachineSections.rebuildReview' });
    // Nothing about a machine that is being deleted is changed any more.
    const canReshape = canManage && !attached && !includedHours && machine.creationState === 'active' && !isManagedMachineBeingDeleted(machine);
    // Native controls sit at the receipt's foot, where its cost and launch state the consequence.
    const allReceiptActions: NonNullable<ManagedReceiptModel['secondary']> = (mayStart || creatorScoped) && bound && machine.archivedAt === undefined ? [
        ...(mayStart && machine.creationState === 'active' ? managedReceiptPowerIntents(machine, supportedIntents, enrolledMachine && reachabilityScope ? {
            machineId: enrolledMachine.id,
            online: enrolledPresence?.online ?? false,
        } : undefined) : []).filter(intent => canManage || intent === 'start' || intent === 'resume').map(intent => {
            return { label: t(`managedMachines.actions.${intent}`), testID: `managed-machine.${intent}`, tone: 'bordered' as const,
                ...(intent === 'stop' ? { icon: <Icon name="stop" size={14} color={theme.colors.text.primary} /> } : {}),
                // Someone who may only use it may not see the computer that manages it: then the Home says whether it answers.
                disabled: !settled || resourceGone || Boolean(machine.controller && (canManage || controller)
                    && (intent === 'start' || intent === 'resume') && wakeAvailability.kind === 'unavailable'),
                loading: pending === 'machines.managed.power.set',
                onPress: () => fireAndForget(run('machines.managed.power.set', { ...target, when: 'now', expectedRevision: machine.intentRevision,
                    intent }), { tag: 'ManagedMachineSections.power' }) };
        }),
        ...(canReshape && !resourceGone ? [{ label: t('managedMachines.resize.title'),
            testID: 'managed-machine.resize', tone: 'bordered' as const, disabled: !canMutate,
            loading: pending === MANAGED_RESIZE_ACTION_ID_V1, onPress: reviewResize }] : []),
        ...(canReshape && supportedIntents.includes('rebuild') ? [{ label: t('managedMachines.actions.rebuild'), testID: 'managed-machine.rebuild',
            tone: 'bordered' as const, disabled: !canRebuild,
            loading: pending === 'machines.provisioners.options' || pending === 'machines.managed.rebuild', onPress: reviewRebuild }] : []),
        // Reinstalled and not movable: nothing can delete it from here any more, and the page offers Remove instead.
        ...((canManage || creatorScoped) && supportedIntents.includes('delete') && !(controllerReinstalled && !movable) ? [{ label: t('managedMachines.actions.delete'), testID: 'managed-machine.delete',
            tone: 'text' as const, disabled: !canDelete && !pendingDeleteApprovalId,
            loading: pending === 'machines.managed.references.get' || pending === 'machines.managed.delete', onPress: () => reviewDependencies() }] : []),
    ].map(action => controllerGone && canManage ? { ...action, disabled: true, disabledReason: controllerReason } : action) : [];
    const receiptController = machine.reviewedFacts?.controller ?? machine.controller;
    const receipt: ManagedReceiptModel = { ...buildManagedConfigurationReceipt({ launch: machine.launch,
        setup: machine.machineSetup?.setup, reviewedFacts: machine.reviewedFacts,
        ...(attached ? { attachment: { prices: machine.observation?.prices } } : {}),
        providerTitle: provisionerPresentation.title ?? policyParent?.providerTitle ?? null,
        mark: includedHours ? <CloudComputerMark size={MANAGED_PROVISIONER_MARK_SIZE.receipt} /> : provisionerPresentation.markAt(MANAGED_PROVISIONER_MARK_SIZE.receipt),
        localized: provisionerPresentation.localized,
        homeName: resolveHomeDisplayLabel(getServerProfileById(props.serverId), props.serverId), preset: machine.preset, created: true,
        // A resource that no longer exists neither runs nor bills: its receipt is only the record of how it was made.
        ...(resourceConfirmedAbsent ? { absent: true } : {}),
        ...(includedHours ? { includedHours: describeCloudComputerHours(includedHours, cloudComputerOffer, hoursHeld) } : {}),
        nativeLifetimePresented: policyParent?.capabilities.finiteOnly === true,
        // The reviewed controller is usually the current one: then it is the same name, pending or read, as the page's.
        // An Account-created machine has no controller: no Managed from row (58d U4/U7).
        ...(!receiptController ? { managedBy: 'account' as const } : {}),
        controllerName: !receiptController ? undefined : sameStrictJsonValue(receiptController, machine.controller) ? controllerName
            : controllerNameOrPending(controllerMachines?.find(candidate =>
                candidate.id === receiptController.machineId
                && candidate.installationId === receiptController.installationId), controllerMachines),
        credentialPresentations: credentialPresentation.presentationsByKey, othersAccounts: creatorScoped }),
        ...(includedHours?.kind === 'home' && includedHours.size ? { spec: managedSizeDimensions(cloudComputerSizeFacts(includedHours.size)).join(' · ') } : {}),
        ...(allReceiptActions.length ? { secondary: allReceiptActions } : {}) };
    const credentialNames = receipt.facts.filter(fact => fact.id.startsWith('credential:')).map(fact => fact.value).join(', ');
    const nativeEndState = resolveManagedNativeEndState({
        provider: provisionerPresentation.title ?? policyParent?.providerTitle ?? t('common.machine'),
        nativeExpiry: machine.observation?.nativeExpiry,
        finiteOnly: capabilities?.finiteOnly,
        duration: machine.reviewedFacts?.nativeFacts?.duration,
    });
    const nativeExpiryDescription = nativeEndState ? describeManagedLifecycleState(nativeEndState).line : undefined;
    const providerName = provisionerPresentation.title ?? policyParent?.providerTitle;
    const enrolledDaemonState = StoredMachinePublishedDaemonStateV1Schema.safeParse(enrolledMachine?.daemonState);
    const guestPayloadStale = isManagedGuestPayloadStale({
        installedVersion: enrolledDaemonState.success ? enrolledDaemonState.data.cliVersion : null,
        payloadVersion: controller?.daemonState?.cliVersion,
    });
    // The consequence says what the rule means for the bill, from the provider's own billing facts.
    // A provider that parks by suspending says Suspend, from the same resolver that picks the native intent.
    const parking = retentionParking(supportedIntents);
    // On included hours nothing is billed here: what a rule means is the hours it uses, or what it deletes.
    const consequence = (retention: MachineRetentionPolicyV1['retention']) => includedHours
        ? retention.kind !== 'until-delete' && retention.effect === 'delete'
            ? describeRetentionConsequence(retention, { location: 'local', stoppedBilling: 'unknown', provider: '' }) : t('cloudComputers.hoursWhileOn')
        : billing && providerName
        ? describeRetentionConsequence(retention, { location: billing.location, stoppedBilling: billing.stoppedBilling, provider: providerName,
            ...(billing.storageCharges ? { storageCharges: billing.storageCharges } : {}),
            parking, ...(provisionerPresentation.kindTitle ? { kind: provisionerPresentation.kindTitle } : {}) })
        : describeRetention(retention, undefined, parking);
    const creationContext: ManagedCreationContext = { provider: providerName, operation, guestPayloadStale,
        ...(reachabilityScope && enrolledMachine?.installationId ? { enrolledMachine: {
            machineId: enrolledMachine.id, installationId: enrolledMachine.installationId,
            online: enrolledPresence?.online ?? false,
            serviceManaged: enrolledDaemonState.success && enrolledDaemonState.data.serviceManaged === true,
            activeAt: (enrolledActivity ?? readMachineActivity(enrolledMachine)).activeAt ?? undefined,
        } } : {}),
        providerAvailable: (!machine.controller || requiredController) && provisionerPresentation.projectionReady ? provisionerPresentation.title !== null : undefined,
        ...(controller && controllerPresence && typeof controllerName === 'string' ? { controller: { name: controllerName, online: controllerPresence.online } } : {}),
        // Until its hours are read, the page doesn't promise what would start it.
        asleepWake: cloudComputerOffer.loading ? undefined : resolveManagedAsleepWake({ wakeOnAcceptedMessage: policy.wakeOnAcceptedMessage, availability: wakeAvailability,
            controllerName: controllerName ?? null, hours: readCloudComputerAsleepHours(includedHours, cloudComputerOffer.offer) }),
        ...(startApprovalId ? { startWaiting: true } : {}) };
    // One recovery for a Machine that needs attention (retry, update or restart), decided by the recovery owner from the
    // facts this page already holds; the press runs through this page's dispatch for its pending, approval and failure.
    const recovery = useMachineRecovery({ managed: machine, online: creationContext.enrolledMachine?.online ?? null,
        guestPayloadStale, operation, providerAvailable: creationContext.providerAvailable, execute: props.executeAction });
    // Asleep with its disk kept, Start is the next step: it moves to the state row that opens the page, the same action
    // and the same offer, so it is one press from where the person looks on every width.
    const canStart = canStartAsleepManagedMachine(creationContext.asleepWake);
    // Some providers call it Resume; for the person it is the same Start.
    const starts = (action: Readonly<{ testID?: string }>) => action.testID === 'managed-machine.start' || action.testID === 'managed-machine.resume';
    const startAction = canStart ? allReceiptActions.find(action => starts(action) && !action.disabled) : undefined;
    const asleepWithStorage = managedCreationState(machine, creationContext).kind === 'stoppedStorage';
    const offerStartOnRow = startAction !== undefined && asleepWithStorage;
    const receiptActions = offerStartOnRow || !canStart ? allReceiptActions.filter(action => !starts(action)) : allReceiptActions;
    const pageReceipt: ManagedReceiptModel = receiptActions === allReceiptActions ? receipt : { ...receipt, secondary: receiptActions };
    const policyFailurePresentation = policyFailure ? presentManagedReadFailure(policyFailure, machine.launch.provider.pluginId, provisionerPresentation.localized) : null;
    const keep: ManagedKeepProps = { policy, inherited: false, defaultPolicy: policyParent?.policy,
        // The reviewed facts already say whether it is finite, so the read-only rule keeps the shape it will have.
        finiteOnly: capabilities?.finiteOnly,
        capabilitiesAvailable: policyParent !== null && !controllerGone,
        // Why nothing manages it stands in full under Managed from.
        unavailableReason: controllerGone ? t('managedMachines.controller.unmanaged')
            : othersController ? t('managedMachines.controller.othersSetting') : policyFailurePresentation?.reason ?? (policyRead?.kind === 'pending'
            ? t('managedRetention.waitsForProvider', { provider: providerName ?? t('common.machine') }) : undefined),
        unavailableDetails: controllerGone || othersController ? undefined : policyFailurePresentation?.technicalDetails,
        nativeExpiry: nativeExpiryDescription,
        effects: supportedMachineRetentionEffectsV1(supportedIntents), parking,
        canWake: isMachineRetainedWakeEligibleV1(policy.retention, { supportedIntents }),
        // The provider's latest rates, else the reviewed ones it was created at.
        costs: describeKeepCosts(includedHours ? undefined : machine.observation?.prices ?? machine.reviewedFacts?.prices),
        // A live machine is where an explicit, reviewed deadline is set (plan 52); the Action still asks first.
        deadline: true,
        consequence, disabled: !canMutate || !policyParent || controllerGone, onChange: changePolicy,
        onCancel: () => { submittedPolicyRef.current = null; setProposedPolicy(null); },
        onReset: resetPolicy };
    const keepChannel = useLiveValueChannel(keep);
    const installationOperation = currentManagedCreationOperation(machine, operation);
    // A Setup, installation or Check now failure answers beside the control that was pressed; the others close the page.
    const failureCard = error ? <SurfaceStateCard kind="error" size="line" title={error === 'intent_changed'
        ? t('managedRetention.conflict') : error === 'managed_binding_move_incomplete'
            ? t('managedController.moveIncomplete') : failure?.reason ?? t('common.requestFailed')} diagnosticCode={error}
        reason={failure?.mayRunAtProvider ? t('managedCleanup.consoleHelp') : undefined}
        testID="managed-machine.control-error" /> : null;
    // The Setup row stays while its Action runs. An outstanding approval leaves it disabled.
    const setupActionPending = approval.approvalPending ? undefined : pending === 'machines.setup.apply' ? 'retry' as const
        : pending === 'machines.managed.setup.skip' ? 'skip' as const : undefined;
    const setupRecovery = canPresentCreationRecovery && machine.enrolledMachineId ? {
        pending: setupActionPending, disabled: !canRecoverCreation,
        ...(machine.preset ? { retry: () => fireAndForget(runConfirmed('machines.setup.apply', {
            homeId: machine.homeId, machineId: machine.enrolledMachineId!,
        }), { tag: 'ManagedMachineSections.retrySetup' }) } : {}),
        ...(canManage ? { skip: () => fireAndForget(runConfirmed('machines.managed.setup.skip',
            { ...target, expectedIntentRevision: machine.intentRevision }), { tag: 'ManagedMachineSections.skipSetup' }) } : {}),
    } : undefined;
    const installationPrompt = readManagedInstallationPrompt(installationOperation);
    // Someone who can't read the managing computer's task still has the sign-in the Home keeps waiting for them.
    const waitingSignIn = useInboxMachineSignInItems(props.binding ?? null).find(item => item.openTarget.managedId === machine.id)?.openTarget;
    const signIn = useMachineSignInConfirmation(waitingSignIn, confirmSignIn);
    // A computer that already works is asked again only for full access: the question's one answer is that button.
    const fullAccessQuestion = creatorScoped && machine.enrolledMachineId && installationPrompt?.kind === 'auth.approveRemoteProvisioning'
        ? installationPrompt : null;
    // The creator observer answers enrollment on its own; while that answer is pending, `pending` hides this control,
    // and if it was refused, the question stays open here for the member to answer.
    const answerPrompt = canRecoverCreation && (currentControllerAvailable || creatorScoped) && installationPrompt && !fullAccessQuestion
        && installationOperation ? (approved: boolean) => {
        const { taskId, ...prompt } = installationPrompt;
        const correlation = { ...target, serverId: props.serverId, operationId: installationOperation.snapshot.operationId, taskId };
        if (prompt.kind === 'administrator.establish') {
            // No password means no administrator, so declining ends the paid creation through its own Action, as the creation flow does.
            if (!approved) { cancelCreation(); return; }
            fireAndForget(answerManagedCreationEstablish({ prompt,
                isCurrent: () => props.current && props.binding?.isCurrent() === true,
                respond: async password => await run('machines.managed.bootstrap.respond',
                    { ...correlation, purpose: 'establish', promptId: prompt.promptId, password })
                    ? { kind: 'completed', value: undefined } : { kind: 'failed', code: 'respond_failed' },
                // This row keeps its own Cancel: closing the password dialog leaves the question open instead of ending a paid creation.
                decline: async () => ({ kind: 'failed', code: 'prompt_dismissed' }),
            }), { tag: 'ManagedMachineSections.answerEstablishPrompt' });
            return;
        }
        fireAndForget(run('machines.managed.bootstrap.respond', { ...correlation, purpose: 'approve', prompt, approved }),
        { tag: 'ManagedMachineSections.answerPrompt' });
    } : undefined;
    const resourceEnded = resourceConfirmedAbsent;
    const signsInAgain = installationOperation?.snapshot.state === 'running' && installationOperation.snapshot.actionId === MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1;
    const giveFullAccess = () => fireAndForget((async () => {
        if (fullAccessQuestion && installationOperation) {
            // Asked on an earlier visit, and still waiting for the person.
            const { taskId, ...prompt } = fullAccessQuestion;
            await run('machines.managed.bootstrap.respond', { ...target, serverId: props.serverId,
                operationId: installationOperation.snapshot.operationId, taskId, purpose: 'approve', prompt, approved: true, fullAccess: true });
            return;
        }
        await runConfirmed(MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1, buildManagedInstallationRetryInput(machine, { signInAgain: true }), result => {
            fullAccessOperationId.current = ManagedMachineActionOutputSchemasV1[MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1].parse(result).operation?.operationId ?? null;
        });
    })(), { tag: 'ManagedMachineSections.giveFullAccess' });
    // Only the member it was made for sees this, and only while it works without their key.
    const worksWithoutKey = enrolledMachine?.accessClass === 'restricted' && machine.creationState === 'active' && !resourceEnded;
    const fullAccess = !worksWithoutKey ? null : includedHours ? cloudComputerOffer.offer?.encrypted === true ? <ManagedMachineFullAccessSection /> : null
        : creatorScoped && machine.controllerAccess ? <ManagedMachineFullAccessSection give={{ onPress: giveFullAccess,
            loading: pending === MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1 || signsInAgain && !fullAccessQuestion,
            disabled: !canRecoverCreation || signsInAgain && !fullAccessQuestion || wakeAvailability?.kind === 'unavailable',
            ...(wakeAvailability?.kind === 'unavailable' ? { waitsFor: controllerRequired(controllerName) } : {}) }} /> : null;
    const offersDeleteNow = canDelete && (currentControllerAvailable || creatorScoped);
    const canCancelCreation = !attached && !machine.enrolledMachineId && machine.creationState === 'active' && machine.allocation !== 'confirmed-absent';
    const cancelCreation = () => fireAndForget(runConfirmed('machines.managed.cancel', { ...target, expectedIntentRevision: machine.intentRevision }),
        { tag: 'ManagedMachineSections.cancel' });
    // One destructive action, decided by the lifecycle owner: once a bound resource can be deleted, Delete is it and
    // the closing Cancel creation row would end the same resource a second way (TH MB-6).
    const canCancelCreationRow = (canManage || creatorScoped) && canCancelCreation
        && resolveManagedDestructiveAction({ allocation: machine.allocation, deleteSupported: supportedIntents.includes('delete') }) === 'cancelCreation'
        && !describeManagedCreation(machine, creationContext).actions.includes('cancel');
    // Changed here means it differs from the default it would reset to; otherwise say what the rule governs.
    const policyDescription = policyParent && !sameStrictJsonValue(policyParent.policy,
        { retention: policy.retention, wakeOnAcceptedMessage: policy.wakeOnAcceptedMessage })
        ? t('managedRetention.changedFor', { name: machineName }) : t('managedRetention.policyDescription');
    // Its own rule decides when it stops; its files then stay as long as this Home keeps them. Once stopped, the state row dates it.
    const keptDescription = includedHours && machine.hostedLifecycle?.deleteAt == null
        ? `${policyDescription} ${t('cloudComputers.keptAfterStop', { days: HOSTED_SANDBOX_DELETE_AFTER_MS / 86_400_000 })}` : policyDescription;
    // The hours that paid for it are no longer this person's: it runs on until it stops, then never starts again.
    const hoursGone = !resourceEnded && creationContext.asleepWake?.kind === 'hoursGone';
    // Delete… opens its review in place, under the receipt that holds it (destructive pattern): what references it,
    // who has access and who is using it, then the one closing decision with its consequence.
    const deleteReviewView = reviewedDependencies ? <View ref={deleteReviewRef} testID="managed-machine.delete-review">{reviewedDependencies.references.length > 0 || reviewedDependencies.coverage === 'partial'
        ? <ItemGroup title={t('managedMachines.dependencies.title')} description={reviewedDependencies.references.length > 0 ? t('managedMachines.dependencies.unchanged') : undefined}>
            {reviewedDependencies.references.map(reference => <Item key={`${reference.kind}:${reference.id}`}
                title={reference.name || reference.id} subtitle={reference.id} mode="info" showChevron={false}
                testID={`managed-machine.delete-reference.${reference.kind}:${reference.id}`} />)}
            {reviewedDependencies.coverage === 'partial' ? <SurfaceStateCard kind="warning" size="line"
                title={t('managedMachines.dependencies.partial')} diagnosticCode={reviewedDependencies.unavailable.join(', ') || undefined}
                testID="managed-machine.delete-coverage" /> : null}
        </ItemGroup> : null}
        {machine.enrolledMachineId && props.binding?.scope ? <MachineDeleteAudience testID="managed-machine.delete-audience"
            machineId={machine.enrolledMachineId} machineName={machineName} scope={props.binding.scope}
            online={creationContext.enrolledMachine?.online ?? null} /> : null}
        {machine.enrolledMachineId && props.binding?.scope && !resourceEnded ? <SurfaceStateCard kind="warning" size="line"
            title={describeManagedMachineDeleteWork(props.binding.scope, machine.enrolledMachineId)}
            testID="managed-machine.delete-work-warning" /> : null}
        {/* The decision is one quiet button row: the way back, then the irreversible step last, then its consequence. */}
        <ManagedDecisionRow testID="managed-machine.delete-decision" footnote={describeManagedMachineDeleteEffect(props.serverId, machine, machineName, capabilities)}
            onCancel={canDelete ? () => setDeleteReview(null) : undefined}
            confirm={{ label: t('managedMachines.actions.deleteMachine'), testID: 'managed-machine.delete-confirm', disabled: !canDelete,
                loading: pending === 'machines.managed.delete', onPress: () => fireAndForget(deleteReviewed(), { tag: 'ManagedMachineSections.delete' }) }} /></View> : null;
    const resizeReviewView = resizeReview ? <ManagedMachineResize key={`${resizeReview.snapshot.id}:${resizeReview.observation?.observedAt ?? 0}`}
        machine={{ ...resizeReview.snapshot, observation: resizeReview.observation }} descriptor={provisionerPresentation.descriptor} disabled={!canMutate}
        pending={pending === MANAGED_RESIZE_ACTION_ID_V1} onCancel={() => setResizeReview(null)}
        onConfirm={size => fireAndForget((async () => {
            const binding = props.binding;
            const interest = interestRef.current;
            if (!binding?.isCurrent() || !interest || interest.signal.aborted) return;
            const prepared = await prepareManagedMachineResizeInputForSnapshot(binding.scope, resizeReview.snapshot, size, interest.signal);
            if (!binding.isCurrent() || interest.signal.aborted) return;
            if (prepared.kind === 'failed') {
                setError(describeManagedActionFailureDiagnostic(prepared.code));
                return;
            }
            if (prepared.kind === 'unchanged') {
                setResizeReview(null);
                return;
            }
            await runConfirmed(MANAGED_RESIZE_ACTION_ID_V1, prepared.input, value => {
                const output = ManagedMachineActionOutputSchemasV1['machines.managed.resize'].parse(value);
                setResizeResult(output);
                if (output.result.kind === 'confirmed') setResizeReview(null);
            });
        })(), { tag: 'ManagedMachineSections.resize' })} /> : null;
    const resizeResultView = resizeResult ? <ManagedMachineResizeResult output={resizeResult} /> : null;
    return <ManagedReceiptColumns receipt={pageReceipt} compact={compact} compactReceipt={includedHours ? 'first' : 'last'} testID="managed-machine.detail"
        receiptFollowUp={<>{resizeReviewView}{resizeResultView}{deleteReviewView}</>}>
        {hoursGone ? <AttentionBanner testID="managed-machine.hours-gone" tone="warning"
            title={t(includedHours?.teamId ? 'cloudComputers.teamHoursGone' : 'cloudComputers.ownHoursGone')}
            description={machine.hostedLifecycle?.deleteAt == null ? t('cloudComputers.hoursGoneWhenStopped')
                : t('cloudComputers.filesDeletedOn', { date: formatAsOfTime(machine.hostedLifecycle.deleteAt) })} /> : null}
        {deleteWarning ? <AttentionBanner testID="managed-machine.delete-warning" tone="warning" announce="status"
            title={deleteWarning.title} description={deleteWarning.description} /> : null}
        {pendingDeleteApprovalId
            ? <AttentionBanner testID="managed-machine.approval" tone="neutral"
                title={resolveActionTitle('machines.managed.delete', null)} description={t('approvals.waitingForYou')}
                action={approvalAction} />
            : approvalPresentation?.kind === 'generic' && approvalPresentation.artifactId !== startApprovalId ? <AttentionBanner testID="managed-machine.approval" tone="neutral"
                title={t('approvals.title')} description={t('approvals.status.open')}
                action={approvalAction} />
            : null}
        <ManagedCreationProgress machine={machine} operation={operation} setupRecovery={setupRecovery} recoveryFailure={failure?.placement === 'recovery' ? failureCard : undefined} provider={providerName}
            hasCheckFailure={attached && failure?.placement === 'check'}
            enrolledMachine={creationContext.enrolledMachine} asleepWake={creationContext.asleepWake} title={machineName}
            startWaiting={creationContext.startWaiting}
            guestPayloadStale={guestPayloadStale}
            {...(props.staleRead ? { staleRead: props.staleRead } : {})}
            {...(!pendingDeleteApprovalId ? { reviewApproval: (artifactId: string) => router.push(
                `/inbox/approvals/${encodeURIComponent(artifactId)}?serverId=${encodeURIComponent(props.serverId)}` as never) } : {})}
            answerPrompt={answerPrompt}
            {...(waitingSignIn && !installationPrompt && !worksWithoutKey ? { signIn } : {})}
            checking={pending === 'machines.managed.inspect' && inspectPurpose === 'check'}
            starting={pending === 'machines.managed.power.set'}
            providerAvailable={creationContext.providerAvailable}
            mark={includedHours ? <CloudComputerMark size={MANAGED_PROVISIONER_MARK_SIZE.row} /> : provisionerPresentation.markAt(MANAGED_PROVISIONER_MARK_SIZE.row)} controller={creationContext.controller} handlers={{ ...(props.current && !resourceConfirmedAbsent ? { checkNow: () => inspect() } : {}),
            ...(offerStartOnRow ? { start: startAction.onPress } : {}),
            ...(startApprovalId && asleepWithStorage ? { review: () => openApproval(startApprovalId) } : {}),
            ...(canCancelCreation && canRecoverCreation ? { cancel: cancelCreation } : {}),
            ...(recoveryConsoleUrl ? { openProvider: () => {
                if (!props.binding?.isCurrent()) return;
                fireAndForget(openExternalUrl(recoveryConsoleUrl), { tag: 'ManagedMachineSections.openConsole' });
            } } : {}),
            ...(canRemove ? { remove: reviewRemoval } : {}),
            // An ended resource's lifecycle offers Create another: the same configurator, made like its preset on its controller.
            ...(props.current && props.binding?.isCurrent() === true && canManage ? { createAnother: () => router.push(
                buildManagedMachineConfigurationRoute({ serverId: props.serverId, provisioner: buildQualifiedPluginContributionKey(machine.launch.provider),
                    ...(machine.controller ? { controller: machine.controller } : {}),
                    ...(machine.preset ? { presetId: machine.preset.id } : {}) }) as never) } : {}),
            ...(offersDeleteNow ? { deleteNow: () => reviewDependencies(), tryAgain: () => reviewDependencies() } : {}),
            ...(canMutate && props.binding?.accountId === machine.custodianAccountId ? {
                reconnect: () => {
                    // Native failure currently names no account; only a sole launch credential identifies the repair target.
                    const credential = machine.launch.credentials?.length === 1 ? machine.launch.credentials[0] : undefined;
                    const account = credential && 'account' in credential ? credential.account : undefined;
                    fireAndForget(presentConnectSheet({ scope: props.binding?.scope ?? null, service: account?.service, intent: 'link',
                        ...(account ? { intent: 'reconnect', account } : {}) }),
                        { tag: 'ManagedMachineSections.reconnect' });
                },
                ...(creationContext.providerAvailable === false ? { reinstall: () => router.push({ pathname: SETTINGS_ROUTES.plugins,
                    params: { serverId: props.serverId, ...(machine.controller ? { machineId: machine.controller.machineId } : {}) } }) } : {}),
            } : {}),
            ...(canRecoverCreation && (!machine.controller || currentControllerAvailable || creatorScoped && machine.controllerAccess) && recovery.kind !== 'unavailable' ? {
                // The press is the person's yes: the button names what it does, so no window asks a second time.
                reinstall: () => fireAndForget(runConfirmed(recovery.actionId, recovery.input), { tag: 'ManagedMachineSections.retryInstall' }),
            } : {}) }} />
        {failure?.placement === 'check' ? failureCard : null}
        {/* Ended (lab m-life): the record says what went and what stays; nothing is left to check or read. */}
        {resourceConfirmedAbsent && managedConfirmedAbsenceState(machine).kind === 'absent' ? <ItemGroup testID="managed-machine.ended-record" surface="none"
            title={t('managedPower.endedRecordTitle')} description={t('managedPower.endedRecord')}>{null}</ItemGroup> : null}
        {/* A request canceled before anything was made has no session rule to follow: its state row is the whole story. */}
        {attached || isManagedCreationCanceledBeforeMade(machine) ? null
            : <ManagedCreationScopeRuleSection machine={machine} serverId={props.serverId} binding={props.binding}
                disabled={!canMutate || pending !== null} supportedEffects={supportedMachineRetentionEffectsV1(supportedIntents)}
                onChange={effect => { fireAndForget(run('machines.managed.retention.update', { ...target,
                    expectedIntentRevision: machine.intentRevision, creationScopeRetention: effect === 'keep' ? null : { effect } }),
                    { tag: 'ManagedMachineSections.scopePolicy' }); }} />}
        {/* A resource confirmed gone, one that can't start again, or a creation canceled has nothing left to keep; its state row says what remains. */}
        {attached || resourceEnded || hoursGone || machine.creationState !== 'active' ? null : <ManagedMachinePolicySection testID="managed-machine.policy" description={keptDescription} keep={keep} readOnly={!canManage}
            compactSummary={compact ? { summary: describeRetention(policy.retention, undefined, parking),
                onPress: () => {
                    closeKeepSheet();
                    keepSheetRef.current = showManagedKeepSheet(keepChannel, 'managed-machine.policy-sheet');
                } } : undefined} />}
        {/* A resource that no longer exists has nothing left to manage; the receipt keeps where it was managed from. */}
        {resourceEnded || !machine.controller ? null : requiredController && controllerName !== undefined ? <ManagedMachineControllerSection testID="managed-machine.controller"
            // Keep it already says the offline controller is what it waits for; the row's presence says the rest (TH D-J).
            description={!resourceEnded && machine.creationState === 'active' && controllerPresence?.online === false
                ? undefined : controllerRequired(controllerName)}
            controller={{ name: controllerName, icon: machineMark, online: controllerPresence!.online,
                presence: controllerPresence!.label, move: billing?.location === 'local' ? { kind: 'fixed' }
                    : canMove ? { kind: 'movable', onPress: reviewMove }
                        : { kind: 'unavailable' } }} />
            : controllerName === null ? <ItemGroup title={t('managedMachines.config.managedFrom')} description={controllerRequired(null)}>
                <ItemLoadStateRows state={PENDING_READ} rows={1} lines={2} testID="managed-machine.controller.pending" /></ItemGroup>
            : <ItemGroup title={t('managedMachines.config.managedFrom')}><Item title={controllerName
                ?? t(othersController ? 'managedMachines.controller.othersMachine' : 'common.unavailable')}
                subtitle={controllerReason} subtitleLines={0} mode="info" showChevron={false}
                testID="managed-machine.controller-unavailable" accessoryLayout="adaptive" rightElement={canMove ?
                    <RoundButton title={t('managedController.moveShort')} display="secondary" size="small"
                        testID="managed-machine.controller-unavailable:move"
                        onPress={reviewMove} /> : undefined} /></ItemGroup>}
        {fullAccess}
        {moveReview?.key === reviewKey && canMove ? <ManagedControllerMoveList testID="managed-machine.move-candidates"
            checkingId={moveCheckingId} onCheck={id => fireAndForget(checkMoveDestination(id), { tag: 'ManagedMachineSections.moveCheck' })}
            candidates={(controllerMachines ?? []).map(row => {
                const name = getMachineDisplayName(row, controllerMachines ?? []) ?? row.id;
                const presence = describeMachinePresenceLine(row, presenceNowMs, projectMachineManagedPresence(row, null, name), reachabilityScope);
                const current = machine.controller !== undefined && row.id === machine.controller.machineId
                    && row.installationId === machine.controller.installationId;
                const destination = currentManagedMoveDestination(row, machine, reachabilityScope);
                const result = moveReview.checked.get(row.id);
                const checked = result && sameStrictJsonValue(destination, result.controller) ? result : undefined;
                const reachable = checked?.reachable === true;
                const checkable = destination !== null && presence.online;
                const failure = checked?.failure ? presentManagedReadFailure(checked.failure, machine.launch.provider.pluginId, provisionerPresentation.localized) : null;
                return { id: row.id, name, icon: machineMark,
                    technicalDetails: failure?.technicalDetails,
                    subtitle: failure?.reason ?? (checked && checkable ? t(reachable ? 'managedController.reachableAccount'
                        : 'managedController.unavailableAccount', { account: credentialNames }) : presence.label),
                    online: presence.online, current, reachable, checkable, checked: checked !== undefined };
            })} onMove={moveController} /> : null}
        {sshCommand && !resourceEnded ? <ItemGroup><Item title={t('managedMachines.detail.reachOverSsh')} subtitle={sshCommand} copy={sshCommand}
            showChevron={false} testID="managed-machine.ssh" /></ItemGroup> : null}
        {/* Diagnostics are rare detail: after what people change here (Keep it, Managed from). */}
        {(canReadGuestLogs || canRunGuestCommand) && machine.resource && !resourceConfirmedAbsent ? <ItemGroup title={t('managedMachines.inspect.diagnosticsTitle')}
            description={canReadGuestLogs ? t('managedMachines.inspect.diagnosticsDescription') : undefined}
            surface={guestDiagnostics || canRunGuestCommand ? 'sheet' : 'none'}
            action={canReadGuestLogs ? <RoundButton title={t('managedMachines.inspect.readLog')} display="secondary" size="small" testID="managed-machine.logs.read"
                disabled={!props.current || pending !== null} loading={pending === 'machines.managed.inspect' && inspectPurpose === 'logs'} onPress={readGuestLogs} /> : undefined}>
            {canRunGuestCommand ? <Item title={t('managedMachines.inspect.runCommand')} testID="managed-machine.command.open"
                disabled={!props.current} onPress={() => showManagedMachineCommandSheet({ binding, homeId: machine.homeId,
                    managedId: machine.id, controllerId: machine.controller?.machineId, machineName, executeAction: props.executeAction })} /> : null}
            {guestDiagnostics?.status === 'unavailable' ? <SurfaceStateCard kind="unavailable" size="line"
                title={t('common.unavailable')} diagnosticCode={guestDiagnostics.code}
                diagnosticDetail={[guestDiagnostics.phase, guestDiagnostics.requestId, guestDiagnostics.exitCode]
                    .filter(value => value !== undefined).join(' · ') || undefined} />
                : guestDiagnostics?.status === 'collected' ? <>
                    {guestDiagnostics.snapshot.daemonState ? <Item title={t('common.version')}
                        subtitle={guestDiagnostics.snapshot.daemonState.startedWithCliVersion} mode="info" showChevron={false} /> : null}
                    {guestDiagnostics.snapshot.sessionDiagnostics?.logs.filter(log => log.kind === 'daemon').map((log, index) =>
                        log.status === 'collected' && log.artifact ? <SectionContentRow key={index}>
                            <Text selectable>{log.artifact.content}</Text>
                        </SectionContentRow> : <SurfaceStateCard key={index} kind="unavailable" size="line"
                            title={t('common.unavailable')} />)}
                </> : null}
        </ItemGroup> : null}
        {currentRebuildReview ? <>
            {(['host', 'child'] as const).map(scope => <ItemGroup key={scope} title={t(`managedMachines.rebuildReview.${scope}`)}>
                {currentRebuildReview.effects.map((effect, index) => effect.scope === scope ? <Item key={index}
                    title={effect.title} subtitle={effect.details.join('\n')} subtitleLines={0} mode="info" showChevron={false}
                    testID={`managed-machine.rebuild-effect.${scope}:${index}`} /> : null)}
            </ItemGroup>)}
            <ManagedDecisionRow testID="managed-machine.rebuild-decision" footnote={t('managedMachines.rebuildReview.help')}
                onCancel={canMutate ? () => setRebuildReview(null) : undefined}
                confirm={{ label: t('managedMachines.actions.rebuild'), testID: 'managed-machine.rebuild-confirm', disabled: !canRebuild,
                    loading: pending === 'machines.managed.rebuild', onPress: () => {
                        if (!canRebuild) return;
                        fireAndForget(runConfirmed('machines.managed.rebuild', { homeId: machine.homeId, managedMachineId: machine.id,
                            expectedRevision: machine.intentRevision, kind: 'rebuild', reviewedEffectDigest: currentRebuildReview.reviewedEffectDigest },
                            () => setRebuildReview(null), () => setRebuildReview(null)), { tag: 'ManagedMachineSections.rebuild' });
                    } }} />
        </> : null}
        {/* Remove forgets a resource Delete can no longer end (lab m-life: an ended resource's quiet Remove); a live one keeps Delete. */}
        {canRemove && !(deletesEnded && offersDeleteNow) && removeReviewKey !== reviewKey && !describeManagedCreation(machine, creationContext).actions.includes('remove')
            && !receiptActions.some(action => action.testID === 'managed-machine.delete')
            ? <ItemGroup surface="none"><SectionButtonRow testID="managed-machine.remove-row"
                trailing={<RoundButton title={t('managedMachines.actions.remove')} display="secondary" size="small"
                    testID="managed-machine.remove" onPress={reviewRemoval} />}>
                {null}
            </SectionButtonRow></ItemGroup> : null}
        {removeReviewKey === reviewKey ? <ManagedDecisionRow testID="managed-machine.remove-decision"
            footnote={resourceEnded
                ? t('managedCleanup.archiveEnded') : t('managedCleanup.archiveReview')}
            onCancel={canMutate ? () => setRemoveReviewKey(null) : undefined}
            confirm={{ label: resourceEnded ? t('managedMachines.actions.remove') : t('managedCleanup.acceptManual'),
                testID: 'managed-machine.remove-confirm', disabled: !canRemove,
                loading: pending === 'machines.managed.retire', onPress: () => { if (canRemove) fireAndForget(runConfirmed('machines.managed.retire', { ...target,
                    expectedIntentRevision: machine.intentRevision, manualResponsibility: true }), { tag: 'ManagedMachineSections.remove' }); } }} /> : null}
        {/* An offline controller's banner already carries Cancel; the closing row would say it twice. */}
        {/* A bound resource exists: canceling deletes it. Only a submitted, unbound create may or may not need cleanup. */}
        {canCancelCreationRow ? <ManagedDecisionRow testID="managed-machine.cancel-decision" footnote={machine.allocation === 'bound'
            ? t('managedMachines.detail.cancelDescriptionBound') : t('managedMachines.detail.cancelDescription')}
            confirm={{ label: t('managedMachines.actions.cancelCreation'), testID: 'managed-machine.cancel', disabled: !canRecoverCreation,
                loading: pending === 'machines.managed.cancel', onPress: cancelCreation }} /> : null}
        {failure?.placement ? null : failureCard}
    </ManagedReceiptColumns>;
}



export function ManagedEnrolledMachineSections(props: Readonly<{ enrolledMachineId: string; serverId: string; executeAction?: Execute }>) {
    return <ManagedEnrolledMachineSectionsView enrolled={useManagedEnrolledMachine(props)} />;
}

export function ManagedEnrolledMachineSectionsView(props: Readonly<{ enrolled: ManagedEnrolledMachine }>) {
    const { serverId, inventory, entry, machine, executeAction, deny } = props.enrolled;
    const readApproval = <ManagedMachineReadApprovalNotice serverId={serverId} entry={entry} />;
    if (!machine) return readApproval;
    return <>
        {readApproval}
        {/* A failed re-read is said once, on the state row's freshness; a re-read in flight keeps the last answer quietly. */}
        <ManagedMachineSections key={JSON.stringify([serverId, machine.id])} machine={machine} serverId={serverId}
            binding={inventory.bindings.get(serverId)} current={entry?.status === 'ready'} executeAction={executeAction}
            onChanged={inventory.refresh} onDenied={deny}
            {...(entry?.status === 'error' || entry?.status === 'unsupported' ? { staleRead: { retry: inventory.refresh } } : {})} />
    </>;
}

export type ManagedMachineHeaderIdentity = Readonly<{
    name: string;
    mark: React.ReactNode;
    description: string | null;
    meta: readonly PageHeaderMetaFact[];
    /** Its lifecycle words for the header's presence line (`managedMachineHeaderPresence`). */
    presence: MachineManagedPresence | null;
}>;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** How long it has been up, in its largest whole unit ("3 h", "2 d", "20 min"). */
function formatUptime(ms: number): string {
    const unit = ms >= DAY_MS ? DAY_MS : ms >= HOUR_MS ? HOUR_MS : MINUTE_MS;
    return formatRetentionDuration(Math.max(1, Math.floor(ms / unit)) * unit);
}

/**
 * A created machine's header facts (lab `m-detail`: "Running 3 h" · "Hetzner server 58213904"), from
 * real facts only: power from the provider's own observation and how long it has been running only
 * when the caller knows when it came up. Native resource identities stay in Details, so a generated
 * guest hostname never competes with the machine's own name.
 */
/** Native power and known guest uptime remain dated facts in Details, separate from current reachability. */
export function ManagedMachineNativeObservation(props: Readonly<{
    machine: ManagedMachineReadSnapshotV1; runningSince?: number;
}>) {
    const observation = props.machine.observation;
    if (observation?.availability !== 'present' || !observation.power) return null;
    const now = Date.now();
    const uptime = observation.power === 'running' && props.runningSince !== undefined && props.runningSince <= now
        ? formatUptime(now - props.runningSince) : null;
    const word = uptime ? t('managedMachines.detail.runningFor', { duration: uptime })
        : describeManagedNativePower(observation.power);
    return <Item testID="machine-details-native-power" title={word}
        subtitle={t('surfaceState.asOf', { time: formatAsOfTime(observation.observedAt) })}
        mode="info" showChevron={false} />;
}

/**
 * The created machine's lifecycle for its header presence line, in the one word the Machines rail uses (Asleep,
 * Stopped, Starting…), so the header never says "Offline · last seen" beside a rail that says Asleep.
 */
export function managedMachineHeaderPresence(machine: ManagedMachineReadSnapshotV1,
    enrolledMachine?: Parameters<typeof projectMachineManagedPresence>[0] | null,
    name?: string | null,
    operation?: Parameters<typeof projectMachineManagedPresence>[3],
): MachineManagedPresence | null {
    return machine.enrolledMachineId ? projectMachineManagedPresence(enrolledMachine ?? { id: machine.enrolledMachineId }, machine, name, operation) : null;
}

/**
 * Who a created machine is, for its page header (lab `m-detail`): the provider's mark, where it came
 * from ("Made from the Build box preset."), and its kind beside the ordinary facts. Identity comes from the installed provisioner declaration, so the header asks no
 * machine anything.
 */
export function useManagedMachineHeaderIdentity(machine: ManagedMachineReadSnapshotV1 | undefined, serverId: string): ManagedMachineHeaderIdentity | null {
    const enrolledMachine = useServerScopedMachine(serverId, machine?.enrolledMachineId ?? '');
    const name = useServerScopedMachineLabel(serverId,
        enrolledMachine?.managedInputRuntime?.state === 'starting' ? machine?.enrolledMachineId : null);
    const operation = useManagedMachineActionOperation({ serverId, accountId: machine?.custodianAccountId ?? null, homeId: machine?.homeId ?? '',
        machineId: machine?.controller?.machineId ?? '', managedId: machine?.id ?? '', enrolledMachineId: machine?.enrolledMachineId, managedMachine: machine });
    const presence = machine ? managedMachineHeaderPresence(machine, enrolledMachine, name, operation) : null;
    const fullMachine = machine && !isManagedOpaquePresetMachineV1(machine) ? machine : undefined;
    const presentation = useManagedProvisionerPresentation({ serverId, controller: machine?.controller,
        provider: fullMachine?.launch.provider, schemaVersion: fullMachine?.launch.schemaVersion, purpose: 'picker' });
    // Owner decision D: a Machine made from a preset whose image was rebuilt since says so beside "Made from", through
    // the preset owner's ready summary (no second freshness check).
    const olderImage = useManagedMachineOlderPresetImage(fullMachine, serverId);
    if (!machine) return null;
    if (!fullMachine) return { name: t('common.machine'), mark: <Icon name="desktop" />, description: null, meta: [], presence };
    const provider = presentation.title;
    // The Home made it with its own account: this person never made a preset or chose a provider, so one line names it.
    if (readManagedMachineIncludedHours(fullMachine)) return { name: fullMachine.launch.name,
        mark: <CloudComputerMark size={MANAGED_PROVISIONER_MARK_SIZE.header} />, description: provider ? t('managedMachines.detail.createdOn', { provider }) : null,
        meta: [], presence };
    const presetName = fullMachine.reviewedFacts?.preset?.name;
    const meta: PageHeaderMetaFact[] = provider ? [{ key: 'managed-kind', text: presentation.kindTitle
        ? t('managedMachines.detail.kindFact', { provider, kind: presentation.kindTitle }) : provider }] : [];
    return { name: fullMachine.launch.name, mark: presentation.mark,
        description: fullMachine.workspaceAttachment ? null : presetName ? (olderImage ? t('managedMachines.detail.madeFromPresetOlderImage', { preset: presetName })
            : t('managedMachines.detail.madeFromPreset', { preset: presetName }))
            : !provider ? null : presentation.kindTitle ? t('managedMachines.detail.createdOn', { provider }) : t('managedMachines.detail.created'),
        meta, presence };
}

/** Whether this Machine's recorded image revision is older than the image its preset keeps now. */
function useManagedMachineOlderPresetImage(machine: ManagedMachineReadSnapshotV1 | undefined, serverId: string): boolean {
    const presetId = machine?.preset?.id ?? null;
    // Only a Machine that started from a prepared image has a revision to compare: a cold start reads no presets.
    const imageRevision = machine ? readManagedMachinePresetImageRevision(machine) : undefined;
    const compares = presetId !== null && imageRevision !== undefined;
    const serverIds = React.useMemo(() => (compares ? [serverId] : []), [compares, serverId]);
    const presets = useMachinePresets(serverIds).presetsByServerId[serverId];
    return React.useMemo(() => {
        if (!compares) return false;
        const preset = presets?.find(entry => entry.id === presetId);
        if (!preset || !isOpenedManagedMachinePresetV1(preset)) return false;
        return isMachineImageOlderThanPreset(imageRevision, readPresetPreparedSummary(preset));
    }, [compares, imageRevision, presetId, presets]);
}

type ManagedKeepProps = Omit<ManagedMachineKeepControlProps, 'presentation' | 'testID' | 'showLabel'>;

/**
 * A reviewed decision closes the page as one quiet button row (anatomy: destructive actions): the way
 * back stays quiet, the irreversible step is destructive and last, and its consequence is said once
 * beneath. The button already names the decision, so no row repeats it.
 */
export function ManagedDecisionRow(props: Readonly<{
    testID: string;
    footnote: string;
    onCancel?: () => void;
    confirm: Readonly<{ label: string; testID: string; disabled: boolean; loading: boolean; onPress: () => void }>;
}>) {
    return <ItemGroup surface="none">
        <SectionButtonRow testID={props.testID} footnote={props.footnote} footnoteTestID={`${props.testID}.footnote`}
            // The way back and the decision are one pair: together at the row's end, the irreversible one last.
            trailing={<>
                {props.onCancel ? <RoundButton title={t('common.cancel')} display="inverted" size="small" textStyle={Typography.default()}
                    testID={`${props.testID}.cancel`} onPress={props.onCancel} /> : null}
                <RoundButton title={props.confirm.label} display="destructive" size="small" testID={props.confirm.testID}
                    disabled={props.confirm.disabled} loading={props.confirm.loading} onPress={props.confirm.onPress} />
            </>}>
            {null}
        </SectionButtonRow>
    </ItemGroup>;
}

function showManagedKeepSheet(channel: LiveValueChannel<ManagedKeepProps>, testID: string) {
    return Modal.show({ component: ManagedKeepSheet, props: { channel, testID } });
}

/** The phone's When unused choices: the same Keep it control, following the live policy while open. */
function ManagedKeepSheet(props: Readonly<{ channel: LiveValueChannel<ManagedKeepProps>; testID: string }> & CustomModalInjectedProps) {
    const keep = useLiveValue(props.channel);
    const { setChrome } = props;
    React.useEffect(() => {
        setChrome?.({ kind: 'card', header: 'none', title: t('managedRetention.keepIt'), phonePresentation: 'sheet' });
    }, [setChrome]);
    return <ItemGroup title={t('managedRetention.whenUnused')} description={t('managedRetention.policyDescription')}>
        <SectionContentRow>
            <ManagedMachineKeepControl {...keep} presentation="choices" testID={`${props.testID}.keep`} />
        </SectionContentRow>
    </ItemGroup>;
}

