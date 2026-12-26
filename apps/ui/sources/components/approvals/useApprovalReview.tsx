import * as React from 'react';
import type { SessionInputAdmissionResultV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { View } from 'react-native';
import { useUnistyles } from 'react-native-unistyles';
import { useRouter, type Href } from 'expo-router';
import { joinHappierFacts } from '@happier-dev/plugin-ui/presentation';

import { approvalArtifactBodyMatchesHeaderV1, readApprovalAskingSessionIdV1, type ParsedApprovalArtifactBodyV1 } from '@happier-dev/protocol/approvals/approvalArtifactHeaderV1';
import { actionAutomationTriggerKeyV1, type ApprovalAutomaticChecksV1 } from '@happier-dev/protocol/approvals/approvalAutomaticChecks';
import { readApprovalExecutionFailure } from '@happier-dev/protocol/approvals/approvalExecutionFailure';
import { ApprovalRequesterConfirmationV1Schema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { readDiscussionDraftApproval } from './discussionDraftApproval';
import { readAccountSettingsHistoryRestoreApprovalConflict } from '@/components/settings/account/accountSettingsHistoryRestorePresentation';
import { WorkspaceSyncConflictResolutionResultV1Schema, WorkspaceSyncConflictResolutionV1Schema } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';

import { ApprovalDecisionBar } from './ApprovalDecisionBar';
import { useApprovalResultResend } from './useApprovalResultResend';
import { canStartApprovedRequest, runsInApprovingApp, useApprovalExecutorComputer } from './approvalLeftBehind';
import { useApprovalsDecidingHere } from '@/sync/domains/artifacts/approvalsDecidingHere';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { ApprovalAutomaticChecks, readApprovalAutomaticChecksCarryRefusal, readApprovalAutomaticChecksForRequest, readApprovalAutomaticChecksShown, useApprovalAutomaticChecksControls } from './ApprovalAutomaticChecks';
import { readApprovalQuestionKey } from './approvalAutomaticChecksDecision';
import { Modal } from '@/modal';
import { HappyError } from '@/utils/errors/errors';
import { t } from '@/text';
import { usePreferredLanguage } from '@/text/usePreferredLanguage';
import { useTargetActionApprovalPresentation } from './useTargetActionApprovalPresentation';
import { useApprovalArtifact } from './useApprovalArtifact';
import { presentLockedArtifact } from '@/components/artifacts/presentLockedArtifact';
import {
  storage,
  useServerScopedMachine,
  useServerScopedMachineLabel,
} from '@/sync/domains/state/storage';
import { readDisplayMachineIdForSession } from '@/sync/ops/sessionMachineTarget';
import { resolvePreferredServerIdForSessionId } from '@/sync/runtime/orchestration/serverScopedRpc/resolvePreferredServerIdForSessionId';
import type { PageHeaderMetaFact } from '@/components/ui/layout/PageHeader';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { useViewportClass } from '@/utils/platform/useViewportClass';
import { SectionContentRow } from '@/components/ui/lists/SectionContentRow';
import { ApprovalSessionContextCard } from './ApprovalSessionContextCard';
import { readAccountProfiles } from '@/components/account/readAccountProfiles';
import { useScopedSharingRead } from '@/components/sharing/sharePrincipalNames';
import { ApprovalRequesterConfirmationSection, useApprovalRequesterViewer } from './ApprovalRequesterConfirmationSection';
import { readApprovalOperationCredentialUses } from './approvalRequesterThreadState';
import { describeApprovalAgent, isApprovalAgentRequester, isHappierGuardApproval, readApprovalCausingAccountId, readApprovalRequestViewerDecision, readApprovalRequesterSurface, readDirectApprovalRequesterAccountId, resolveApprovalHomeName } from './approvalRequesterLabels';
import { ApprovalSessionConsentRow, saveConsentWithAnswer, useApprovalRequestSessionConsentChoice } from './ApprovalSessionConsentChoice';
import { ApprovalAcceptedOperationStatusRow, BrowserOpenOperationStatusRow, readApprovalAcceptedOperationId } from './BrowserOpenOperationStatus';
import { ApprovalLeftMachineRow } from './ApprovalLeftMachineRow';
import { readBrowserOpenAcceptance } from '@/sync/domains/browser/firstUse/browserFirstUse';
import { ActionApprovalFieldsCard, ApprovalTechnicalDetails, demoteAskingSessionTarget } from './ActionApprovalFieldsCard';
import { ApprovalReviewFacts } from './ApprovalReviewFacts';
import { readDeploymentReviewApproval, useDeploymentReviewDecision } from './DeploymentReviewApprovalFacts';
import {
  describeProjectCommandApprovalDecisions,
  readProjectCommandApproval,
  useProjectCommandApprovalTitle,
} from './ProjectCommandApprovalFacts';
import { readApprovalArtifactTitleInput, useApprovalRequestTitle } from './approvalRequestTitle';
import { formatApprovalStatusLabel, resolveApprovalDisplayStatus, resolveTargetApprovalDisplayStatus } from './approvalStatusLabel';
import { WorkspaceSyncConflictDetailsView } from '@/components/workspaces/sync/WorkspaceSyncConflictDetailsView';
import { describeApprovalRequestFields, readDatabaseChangeApprovalTarget, resolveApprovalRequestApproveAdmission } from './approvalFieldValues';
import { ApprovalPreviewSummary } from './ApprovalPreviewCard';
import { readApprovalPreviewSummary } from './actionApprovalPresentation';
import { HandoffTargetConsequencesCard, describeHandoffTargetApproval } from './HandoffTargetConsequencesCard';
import { readComputerActLine } from './ComputerActionApprovalCard';
import { CapabilityEnableDetailsDecisions } from '@/components/sessions/capabilities/CapabilityEnableApproval';
import { ResourceProposalBody } from './resourceProposal/ResourceProposalBody';
import { resolveResourceProposalLabels } from './resourceProposal/resourceProposalLabels';
import { useResourceProposalCheck } from './resourceProposal/useResourceProposalCheck';
import { ConfidentialSecretApproval, type ConfidentialSecretTrayPresentation } from './ConfidentialSecretApproval';
import { SECRET_REQUEST_ACTION_ID_V1, SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1 } from '@happier-dev/protocol/actions/actionIds';
import { isResetCreditNotUsed } from '@/components/sessions/usageLimitRecovery/sessionUsageLimitRecoveryOperationFailureAlert';
import { readConfidentialFillSettlement, resolveConfidentialFillOutcome } from './confidentialSecretApprovalModel';
import { useActionApprovalReview, readApprovalCannotRunReason, readApprovalWithheldHint } from './actionApprovalReview';
import { useComputerApprovalChoice, type ComputerApprovalDecisionOptions } from './useComputerApprovalChoice';
import { useEnvironmentBindingApprovalChoice } from './useEnvironmentBindingApprovalChoice';
import { openComputerTargetPickerForSession } from '@/components/computer/openComputerTargetPickerForSession';
import { useCurrentUiContextLocalCommands } from '@/components/appShell/currentUiContext/CurrentUiContextCommands';

import { readApprovalOriginMachineId, readApprovalSessionEndpointLabels } from './approvalEndpointLabels';
import { formatPathRelativeToHome } from '@/utils/sessions/sessionUtils';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';
import {
  alertApprovalFailure,
  ApprovalExecutionError,
  presentRecordedApprovalFailure,
  isApprovalDecisionStale,
  isApprovalReplayRouteUnavailable,
  useApprovalHome,
  useApprovalDecisionHandler,
  type ApprovalDecisionOptions,
} from '@/components/tools/shell/approvals/useApprovalDecisionHandler';
import { presentActionExecutionFailure } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { presentApprovalFailureOutcome } from '@/components/tools/shell/approvals/approvalFailureOutcome';
import { presentApprovalResultDelivery, readApprovalResultDelivery } from '@/components/approvals/approvalResultDelivery';
import { useRetargetNavigationFocusReturnIntent } from '@/keyboard/focusReturn';
import { useApprovalSessionReading } from './useApprovalSessionReading';
import { WorkflowApprovalReason } from './WorkflowApprovalReason';
import { useApprovalRequesterWorkflowRun } from './useApprovalWorkflowRunRow';
import { createWorkflowRunRoute } from '@/sync/domains/workflows/workflowRunRoute';
import { useSessionAudienceContext } from '@/hooks/teams/useSessionAudienceContext';
import { sessionAddressKey } from '@/sync/domains/session/sessionAddress';
import { useServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { getServerProfileById } from '@/sync/domains/server/serverProfiles';
import { projectUiSessionAwareness } from '@/sync/domains/session/awareness/sessionAwareness';
import { projectApprovalArtifactAccountActor } from '@/sync/domains/artifacts/approvalArtifactAccountActor';
import {
  buildSessionContextFacts,
  projectSessionContextPresentation,
} from '@/sync/domains/session/presentation/sessionContextPresentation';

const readMachineHomeDir = (machine: Machine | null) => machine?.metadata?.homeDir ?? null;

/** The picker opener for this page's computer approvals (the page already holds the store). */
const resolveComputerPicker = () => openComputerTargetPickerForSession;

export type ApprovalReviewInput = Readonly<{
  artifactId: string;
  serverId?: string;
  includeAccountActorRoster?: boolean;
  completionHref?: Href;
  completionFocusFrom?: string;
  completionFocusTo?: string;
  /** Where "Back" goes when the request cannot be shown: the host closes its pane (the Inbox's detail); a route goes back. */
  onBack?: () => void;
  /** The existing decision owner accepted this answer, before its Artifact projection catches up. */
  /** `failed`: the approved Action did not succeed, and this review now says why. */
  onDecisionRecorded?: (decision: 'approve' | 'reject' | 'cancel', failed: boolean) => void;
  /** Opens an in-app route from the review (a check's Run or Workflow); a dialog host closes itself first. */
  onOpenRoute?: (route: Href) => void;
  confidentialTray?: ConfidentialSecretTrayPresentation;
}>;

type ReviewArtifact = ReturnType<typeof useApprovalArtifact>;
type ApprovalReviewDecision = (
  decision: 'approve' | 'reject' | 'cancel',
  choice?: Readonly<{ keepUndo?: boolean; computer?: ComputerApprovalDecisionOptions;
    triggerConsent?: ApprovalDecisionOptions['triggerConsent']; cancelingChecks?: true }>,
) => Promise<void>;

type ApprovalReviewResult =
  | { kind: 'loading' }
  | { kind: 'locked'; goBack: () => void; message: string }
  | { kind: 'error'; goBack: () => void; message: string; diagnosticCode: string | null;
      homeUnavailableReason: ReviewArtifact['homeUnavailableReason']; retry: (() => void) | null }
  | {
      kind: 'ready';
      title: string;
      description: string | undefined;
      headerFacts: PageHeaderMetaFact[];
      workflowReason: React.ReactElement | null;
      open: boolean;
      requestNotice: boolean;
      requestGroup: React.ReactElement | null;
      statusFollowsFacts: boolean;
      sections: React.ReactElement;
      decision: React.ReactElement | null;
      decisionBar: React.ReactElement | null;
      capabilityDecisions: React.ReactElement | null;
      compactViewport: boolean;
      workspaceSyncReview: React.ReactElement | null;
      requesterContext: React.ReactElement;
      requesterConfirmationSection: React.ReactElement | null;
      confidential: React.ReactElement | null;
      sessionConsent: React.ReactElement | null;
      request: ParsedApprovalArtifactBodyV1['request'];
      automaticChecks: ReturnType<typeof readApprovalAutomaticChecksForRequest>;
      canAllow: ReviewArtifact['canAllow'];
      automaticCheckSkips: ReviewArtifact['automaticCheckSkips'];
      automaticChecksExecutionAccountName: ReviewArtifact['automaticChecksExecutionAccountName'];
      displayStatus: ReturnType<typeof resolveApprovalDisplayStatus>;
      executionFailure: ReturnType<typeof presentRecordedApprovalFailure> | null;
      pendingOverrideStatus: string | undefined;
      approvable: boolean;
      approveWithheldReason: string | null;
      awaitsRequester: boolean;
      decide: ApprovalReviewDecision;
    };

/**
 * One approval review: its exact-Home reading, its family presenters and its one decision controller.
 * The Inbox page (`ApprovalDetailScreen`) and an in-place review (`ApprovalReviewBody`) compose the
 * same pieces in their own chrome, so a request is read and decided the same way wherever it opens.
 */
export function useApprovalReview(props: ApprovalReviewInput): ApprovalReviewResult {
  const language = usePreferredLanguage();
  const { theme } = useUnistyles();
  const router = useRouter();
  const presentationCommands = useCurrentUiContextLocalCommands(props.confidentialTray ? [] : [{
    key: 'approval.review.back',
    title: t('common.back'),
    invoke: props.onBack ?? router.back,
  }], { unbound: 'local', contextKey: props.artifactId });
  const goBack = React.useCallback(() => {
    void presentationCommands.invoke('approval.review.back');
  }, [presentationCommands]);
  const retargetNavigationFocusReturn = useRetargetNavigationFocusReturnIntent();
  // A route-carried Home is authoritative for background Homes. Without one,
  // retain the incumbent singleton artifact reader; an unrelated active Home
  // is not evidence that this artifact belongs there.
  const [requestedServerId] = React.useState(() => props.serverId?.trim() || null);
  const {
    artifact,
    serverId: artifactServerId,
    accessGrants,
    canAllow,
    automaticCheckSkips,
    automaticChecksExecutionAccountName,
    isLoading,
    homeUnavailable,
    homeUnavailableReason,
    error: loadError,
    errorCode: loadErrorCode,
    refresh: refreshArtifact,
  } = useApprovalArtifact({
    artifactId: props.artifactId, serverId: requestedServerId,
    includeAccountActorRoster: props.includeAccountActorRoster ?? !props.confidentialTray,
  });
  const error = loadError
    ? homeUnavailable
      ? t('actionConfirmations.homeUnavailable')
      : t('approvals.loadError')
    : null;
  const [isDeciding, setIsDeciding] = React.useState(false);
  const [isRetrying, setIsRetrying] = React.useState(false);
  const [recordedAnswer, setRecordedAnswer] = React.useState<Readonly<{
    artifactId: string; question: string; decision: 'approve' | 'reject' | 'cancel'; delivery?: SessionInputAdmissionResultV1;
  }> | null>(null);
  const reportedAnswerRef = React.useRef<string | null>(null);
  const setRecordedDecision = React.useCallback((question: string, decision: 'approve' | 'reject' | 'cancel', delivery?: SessionInputAdmissionResultV1, failed = false) => {
    // Preserve the original decision's delivery; a later retry or Artifact refresh
    // describes a different attempt and cannot rewrite this receipt.
    setRecordedAnswer(current => ({ artifactId: props.artifactId, question, decision,
      delivery: (current?.artifactId === props.artifactId ? current.delivery : undefined) ?? delivery }));
    // Execution and acceptance both record the same answer; its consumers hear it once.
    const answer = `${question}:${decision}`;
    if (reportedAnswerRef.current === answer) return;
    reportedAnswerRef.current = answer;
    props.onDecisionRecorded?.(decision, failed);
  }, [props.artifactId, props.onDecisionRecorded]);
  const decisionInFlightRef = React.useRef(false);

  const matchedBody = React.useMemo(() => artifact && typeof artifact.body === 'string'
    ? approvalArtifactBodyMatchesHeaderV1(artifact.header ?? {}, artifact.body) : null, [artifact]);
  const parsed = React.useMemo(() => {
    const matched = matchedBody;
    if (matched?.family === 'target_action') return { kind: 'target' as const, request: matched.request };
    if (matched?.family === 'built_in') return { kind: 'built_in' as const, request: matched.request };
    return null;
  }, [matchedBody]);
  const builtInExecutionFailure = React.useMemo(() => (
    parsed?.kind === 'built_in' ? readApprovalExecutionFailure(parsed.request) : null
  ), [parsed]);
  const settledDisplayStatus = React.useMemo(() => parsed?.kind === 'built_in'
    ? resolveApprovalDisplayStatus(parsed.request, builtInExecutionFailure)
    : parsed ? resolveTargetApprovalDisplayStatus(parsed.request) : undefined, [parsed, builtInExecutionFailure]);
  const completionHandledRef = React.useRef(false);
  React.useEffect(() => {
    if (completionHandledRef.current || settledDisplayStatus !== 'executed' || !props.completionHref) return;
    completionHandledRef.current = true;
    if (props.completionFocusFrom && props.completionFocusTo) {
      retargetNavigationFocusReturn(props.completionFocusFrom, props.completionFocusTo);
    }
    router.dismissTo(props.completionHref);
  }, [settledDisplayStatus, props.completionFocusFrom, props.completionFocusTo, props.completionHref, retargetNavigationFocusReturn, router]);


  // One reading of the arguments decides both what the card shows and whether the
  // decision may be taken, so an invisible field can never sit behind a live
  // Approve button.
  const bindingChoice = useEnvironmentBindingApprovalChoice({ artifactId: props.artifactId,
    approval: parsed?.kind === 'built_in' ? parsed.request : null,
    serverId: requestedServerId ?? artifactServerId,
  });
  const reviewedBindingRequest = bindingChoice.reviewRequest;
  const review = useActionApprovalReview(parsed?.kind === 'built_in' ? reviewedBindingRequest ?? parsed.request : null,
    requestedServerId ?? artifactServerId);
  const docEditProposal = review?.docEditProposal;
  // A Project's setup or command reads as the machine and the exact command, not as its protocol operands.
  const projectCommand = React.useMemo(
    () => (parsed?.kind === 'built_in' ? readProjectCommandApproval(parsed.request) : null),
    [parsed],
  );
  // A deploy reads as what the installed host says it will do, not as its protocol operands.
  const deploymentReview = React.useMemo(
    () => (parsed?.kind === 'built_in' ? readDeploymentReviewApproval(parsed.request) : null),
    [parsed],
  );
  const projectCommandTitle = useProjectCommandApprovalTitle(projectCommand);
  const projectCommandDecisions = projectCommand ? describeProjectCommandApprovalDecisions(projectCommand) : null;
  // An agent's private Discussion draft is decided as what it does there: Post it, or Decline it (C3 §6).
  const discussionDraft = React.useMemo(
    () => (parsed?.kind === 'built_in' ? readDiscussionDraftApproval(parsed.request) : null), [parsed]);
  const discussionDraftDecisions = discussionDraft ? { approve: discussionDraft.postLabel, reject: discussionDraft.declineLabel } : null;
  // An Agent's enable request is decided by its own controller here too: Allow · Always in <place> · Not now (P8 U8.5).
  const capabilityEnable = review?.capabilityEnable ?? null;
  const request = parsed?.request ?? null;
  const confidentialAction = review?.confidentialAction ?? false;
  const confidentialApproval = review?.confidential ?? null;
  // Secret inputs a consuming Action waits for are chosen in the same prompt; plain Approve never answers them.
  const confidentialInputs = review?.confidentialInputs ?? null;
  const commandSecretRequest = parsed?.kind === 'built_in' && parsed.request.actionId === SECRET_REQUEST_ACTION_ID_V1;
  const secretPrompt = confidentialAction || confidentialInputs !== null || commandSecretRequest;
  // The private section states what the request is for; its fields are not listed a second time beside it.
  const statedByPrivateEntry = confidentialAction || (commandSecretRequest && confidentialInputs !== null && request?.status === 'open');
  const confidentialPrompt = confidentialApproval ?? confidentialInputs;
  // The terminal Artifact retires the private prompt before the Machine returns its reply. Keep the
  // prompt reviewed in this view mounted for that reply and Remember, using the same signed request identity.
  const [openConfidentialReview, setOpenConfidentialReview] = React.useState<Readonly<{
    requestKey: string; bindingKey: string; prompt: NonNullable<typeof confidentialPrompt>;
  }> | null>(null);
  const confidentialRequest = parsed?.kind === 'built_in' && parsed.request.v === 2 ? parsed.request : null;
  const confidentialOrigin = confidentialRequest?.executionOriginV1;
  const confidentialRequestKey = confidentialOrigin && (confidentialPrompt || openConfidentialReview)
    ? JSON.stringify([props.artifactId, confidentialOrigin.serverIdentityId ?? confidentialOrigin.serverId,
        confidentialOrigin.requestId, confidentialOrigin.actionId]) : null;
  const openPrompt = confidentialPrompt && confidentialRequestKey && confidentialRequest?.status === 'open'
    ? { requestKey: confidentialRequestKey, bindingKey: JSON.stringify(confidentialPrompt), prompt: confidentialPrompt } : null;
  const sameRequest = openConfidentialReview?.requestKey === confidentialRequestKey;
  if (openPrompt) {
    if (!sameRequest || openConfidentialReview?.bindingKey !== openPrompt.bindingKey) setOpenConfidentialReview(openPrompt);
  } else if (openConfidentialReview && (!sameRequest || confidentialRequest?.status === 'open')) {
    setOpenConfidentialReview(null);
  }
  const retainedPrompt = sameRequest && confidentialRequest?.status !== 'open' ? openConfidentialReview : null;
  const presentedConfidentialPrompt = retainedPrompt?.prompt ?? confidentialPrompt;
  const bindingKey = retainedPrompt?.bindingKey ?? openPrompt?.bindingKey
    ?? (confidentialPrompt ? JSON.stringify(confidentialPrompt) : null);
  const confidentialReviewKey = `${confidentialRequestKey}:${bindingKey}`;
  const requesterSurface = readApprovalRequesterSurface(parsed?.request ?? null, parsed?.kind === 'built_in');
  const sessionId = parsed?.kind === 'built_in'
    ? parsed.request.v === 2
      ? parsed.request.executionOriginV1.sessionId ?? parsed.request.createdBy.sessionId ?? ''
      : parsed.request.createdBy.sessionId ?? ''
    : parsed?.kind === 'target'
      ? parsed.request.executionOriginV1?.sessionId
        ?? parsed.request.replayPlacement?.defaultSessionId
        ?? parsed.request.createdBy.sessionId
        ?? ''
      : '';
  // An agent can ask about another Session: `sessionId` is then that Session, and this is who asked.
  const requestWithOrigin = parsed?.kind === 'target' ? parsed.request
    : parsed?.kind === 'built_in' && parsed.request.v === 2 ? parsed.request : null;
  const askingSessionId = readApprovalAskingSessionIdV1(requestWithOrigin) ?? sessionId;
  const { replayRoute } = useApprovalHome(
    { id: artifact?.id ?? props.artifactId, header: artifact?.header ?? null },
    parsed?.kind === 'built_in' || parsed?.kind === 'target' ? parsed.request : null,
    sessionId,
    requestedServerId,
  );
  const approvalServerId = React.useMemo(() => {
    if (!parsed) return null;
    if (parsed.kind === 'built_in' && parsed.request.v === 2) {
      return (replayRoute?.serverId
        ?? requestedServerId
        ?? parsed.request.executionOriginV1.serverId.trim()) || null;
    }
    if (parsed.kind === 'target') {
      return replayRoute?.serverId ?? artifactServerId;
    }
    const requestServerId = parsed.kind === 'built_in'
      ? typeof (parsed.request as { serverId?: unknown }).serverId === 'string'
          ? String((parsed.request as { serverId?: string }).serverId).trim()
          : ''
      : '';
    if (requestServerId.length > 0) return requestServerId;
    if (requestedServerId) return requestedServerId;
    return sessionId ? resolvePreferredServerIdForSessionId(sessionId) ?? null : null;
  }, [artifactServerId, replayRoute?.serverId, parsed, requestedServerId, sessionId]);
  const askingWorkflowRun = useApprovalRequesterWorkflowRun(matchedBody, approvalServerId);
  // A deploy names its decision and consequence from its own review (lab d3); others keep the request's title.
  const deploymentDecision = useDeploymentReviewDecision(deploymentReview,
    parsed?.kind === 'built_in' ? parsed.request.actionId : null, approvalServerId,
    parsed?.kind === 'built_in' ? parsed.request.actionArgs : null);
  // A phone pins the decision below the page; wider pages set it right after what is being decided.
  const compactViewport = useViewportClass() === 'compact';
  const approvedWorkspaceSyncResolution = React.useMemo(() => {
    if (parsed?.kind !== 'built_in' || parsed.request.v !== 2
      || parsed.request.actionId !== 'workspace.sync.conflict.resolve') return null;
    const result = WorkspaceSyncConflictResolutionV1Schema.safeParse(parsed.request.actionArgs);
    return result.success ? result.data : null;
  }, [parsed]);
  const reportedWorkspaceSyncOutcome = React.useMemo(() => {
    if (!approvedWorkspaceSyncResolution || parsed?.kind !== 'built_in'
      || parsed.request.status !== 'executed' || !parsed.request.execution?.ok) return null;
    const result = WorkspaceSyncConflictResolutionResultV1Schema.safeParse(parsed.request.execution.result);
    return result.success ? result.data : null;
  }, [approvedWorkspaceSyncResolution, parsed]);
  const approvalOriginHomeId = parsed?.kind === 'built_in' && parsed.request.v === 2
    ? joinHappierFacts(
        parsed.request.executionOriginV1.serverIdentityId?.trim(),
        parsed.request.executionOriginV1.serverId.trim(),
      )
    : approvalServerId;
  const decidingHere = useApprovalsDecidingHere().has(artifact?.id ?? props.artifactId);
  const executorRequest = parsed?.kind === 'built_in' || parsed?.kind === 'target' ? parsed.request : null;
  const computerNotice = useApprovalExecutorComputer(executorRequest, artifact?.id ?? props.artifactId);
  const computerDeleted = computerNotice?.kind === 'deleted';
  const approvedRun = executorRequest !== null && canStartApprovedRequest(executorRequest, computerNotice);
  const approvalRouteUnavailable = Boolean(parsed && (approvedRun || parsed.request.status === 'open') && (homeUnavailable
    || ((parsed.kind === 'built_in' || parsed.kind === 'target') && isApprovalReplayRouteUnavailable(parsed.request))));
  const approvalHomeBlock = React.useMemo(() => ({ cause: `home_${homeUnavailableReason ?? 'unknown'}` as const }), [homeUnavailableReason]);
  // The Home is named as the person knows it. Its exact identity stays the fallback: when this
  // device has no profile for it, or the saved route no longer matches the Home that asked.
  const approvalHomeKnown = Boolean(approvalServerId && !approvalRouteUnavailable && getServerProfileById(approvalServerId));
  const approvalHomeName = approvalHomeKnown ? resolveApprovalHomeName(approvalServerId) : null;
  const decideActionApproval = useApprovalDecisionHandler(
    { id: artifact?.id ?? props.artifactId, header: artifact?.header ?? null },
    parsed?.request ?? null,
    sessionId,
    approvalServerId,
  );
  // C7: a shared Bot's outward request waits for the one person who asked; others read who can act.
  const requesterConfirmation = React.useMemo(() => {
    const subject = ApprovalRequesterConfirmationV1Schema.safeParse(parsed?.kind === 'target'
      || parsed?.kind === 'built_in' && parsed.request.v === 2 ? parsed.request.requesterConfirmation : undefined);
    return subject.success ? subject.data : null;
  }, [parsed]);
  const requesterAccountActor = React.useMemo(() => projectApprovalArtifactAccountActor({
    artifactId: artifact?.id ?? props.artifactId,
    serverId: approvalServerId,
    accountId: requesterConfirmation?.requesterAccountId,
    accessGrants,
  }), [accessGrants, approvalServerId, artifact?.id, props.artifactId, requesterConfirmation?.requesterAccountId]);
  const decidingAccountId = parsed?.request.decision
    && 'decidingAccountId' in parsed.request.decision
    && typeof parsed.request.decision.decidingAccountId === 'string'
      ? parsed.request.decision.decidingAccountId
      : undefined;
  const decidingAccountActor = React.useMemo(() => projectApprovalArtifactAccountActor({
    artifactId: artifact?.id ?? props.artifactId,
    serverId: approvalServerId,
    accountId: decidingAccountId,
    accessGrants,
  }), [accessGrants, approvalServerId, artifact?.id, decidingAccountId, props.artifactId]);
  const requesterMayDecide = useApprovalRequesterViewer(requesterConfirmation, approvalServerId);
  const viewerMayDecide = !requesterConfirmation || requesterMayDecide;
  const requesterOperationCredentialUses = React.useMemo(() => readApprovalOperationCredentialUses(
    parsed?.kind === 'target' ? parsed.request.execution
      : parsed?.kind === 'built_in' && parsed.request.v === 2 ? parsed.request.execution : undefined), [parsed]);
  // An agent's cleanup or stop proposal reads as the same card body as in the transcript (AGW-6).
  const proposal = useResourceProposalCheck(parsed?.kind === 'built_in' ? parsed.request : null, approvalServerId, props.artifactId);
  const proposalLabels = proposal ? resolveResourceProposalLabels(proposal) : null;
  const { resolution: approvalScopeResolution, binding: approvalAccountLifetime } = useServerCredentialAccountScopeBinding(approvalServerId);
  const causingAccountId = readApprovalCausingAccountId(
    parsed?.kind === 'built_in' && parsed.request.v === 2 ? parsed.request.executionOriginV1 : undefined,
  );
  const causingAccount = useScopedSharingRead(causingAccountId, approvalServerId, async (scope, signal, _isCurrent, lifetime) => {
    if (!causingAccountId) return null;
    const profile = (await readAccountProfiles(lifetime, [causingAccountId], signal)).get(causingAccountId);
    return profile ? { v: 1 as const, serverId: scope.serverId, accountId: causingAccountId, profile } : null;
  });
  const targetPresentation = useTargetActionApprovalPresentation(parsed?.kind === 'target' ? parsed.request : null, approvalAccountLifetime);
  const approveAdmission = review?.admission ?? (parsed?.kind === 'target' && parsed.request.status === 'open'
    ? resolveApprovalRequestApproveAdmission(parsed.request, targetPresentation.fieldPresentation) : null);
  const actionFields = React.useMemo(() => approveAdmission?.presentation
    ?? (parsed?.kind === 'built_in' || parsed?.kind === 'target'
      ? describeApprovalRequestFields(reviewedBindingRequest ?? parsed.request, undefined, undefined, targetPresentation.fieldPresentation)
      : null), [approveAdmission, language, parsed, reviewedBindingRequest, targetPresentation.fieldPresentation]);
  const approvalWithheld = approveAdmission?.status === 'unavailable';
  const subjectResolving = approveAdmission?.status === 'unavailable' && approveAdmission.reason === 'subject_resolving';
  const invocationUnavailable = approveAdmission?.status === 'unavailable' && approveAdmission.reason === 'live_invocation_unavailable';
  // A request that can never run says why here too, in the card's words (owner ruling C3).
  const cannotRun = readApprovalCannotRunReason(approveAdmission);

  // Requested by already names an ordinary same-Session target: the fields' one rule keeps only its id in the disclosure.
  const databaseTarget = React.useMemo(() => parsed?.kind === 'target' ? readDatabaseChangeApprovalTarget(parsed.request) : null, [parsed]);
  const shownActionFields = React.useMemo(() => actionFields ? demoteAskingSessionTarget(actionFields, askingSessionId) : actionFields,
    [actionFields, askingSessionId]);
  const { session, name: requesterName, status: requesterStatus, homeObservation } = useApprovalSessionReading(approvalServerId, askingSessionId, approvalScopeResolution, { exactRead: true, homeUnavailable: approvalRouteUnavailable });
  const audienceAddresses = React.useMemo(() => approvalServerId && askingSessionId
    ? [{ serverId: approvalServerId, sessionId: askingSessionId }] : [], [approvalServerId, askingSessionId]);
  const audience = useSessionAudienceContext(audienceAddresses);
  const audiencePresentation = audienceAddresses[0]
    ? audience.presentationsBySessionKey.get(sessionAddressKey(audienceAddresses[0])) : null;
  const ownerMetadata = session ? readSessionOwnerMetadataView(session) : null;
  const machineId = readDisplayMachineIdForSession({
    sessionId: null,
    metadata: ownerMetadata,
  }) || readApprovalOriginMachineId(matchedBody, askingSessionId);
  // The machine is shown by name only; the name holds through a re-read instead of flashing empty.
  const machineLabel = useServerScopedMachineLabel(approvalServerId, approvalServerId ? machineId : '');
  const machineHomeDir = useServerScopedMachine(approvalServerId,
    approvalServerId && !ownerMetadata?.homeDir ? machineId : null, readMachineHomeDir);
  const requesterHomeDir = ownerMetadata?.homeDir || machineHomeDir;
  // Context currentness is source-owned. Its relative age subscribes only at the context-line leaf.
  const contextServerProfile = approvalServerId ? getServerProfileById(approvalServerId) : null;
  const sessionContextFacts = React.useMemo(() => approvalServerId && session
    ? buildSessionContextFacts({
        address: { serverId: approvalServerId, sessionId: askingSessionId },
        serverProfile: contextServerProfile,
        awareness: projectUiSessionAwareness(session, Date.now()),
        viewer: session.viewer,
        audience: audiencePresentation,
        homeDir: requesterHomeDir,
        homeObservation: homeObservation ?? null,
      })
    : null, [approvalServerId, audiencePresentation, contextServerProfile, homeObservation, requesterHomeDir, session, askingSessionId]);
  const sessionContext = React.useMemo(() => sessionContextFacts ? projectSessionContextPresentation(sessionContextFacts) : null, [sessionContextFacts]);
  // The picker outlives the render it was opened from, so a pick is answered by the page as it is then.
  const answerWithComputerChoice = React.useRef<(options: ComputerApprovalDecisionOptions) => void>(() => undefined);
  const answerComputerRequest = React.useCallback((options: ComputerApprovalDecisionOptions) => answerWithComputerChoice.current(options), []);
  const computerChoice = useComputerApprovalChoice({
    answer: answerComputerRequest,
    artifactId: artifact?.id ?? props.artifactId,
    actionId: parsed?.kind === 'built_in' ? String(parsed.request.actionId) : '',
    actionArgs: parsed?.kind === 'built_in' ? parsed.request.actionArgs : null,
    approvedInput: parsed?.kind === 'built_in' && parsed.request.v === 2
      && parsed.request.status !== 'open' && parsed.request.decision?.kind === 'approve'
      ? parsed.request.decision.narrowedInput : undefined,
    executionResult: parsed?.kind === 'built_in' && parsed.request.v === 2 && parsed.request.execution?.ok
      ? parsed.request.execution.result : undefined,
    preview: parsed?.kind === 'built_in' ? parsed.request.preview : null,
    sessionId,
    serverId: approvalServerId,
    accountLifetime: approvalAccountLifetime,
    resolveOpenPicker: resolveComputerPicker,
  });
  const computerAction = computerChoice.presentation;
  const chooseComputerTarget = computerChoice.chooseTarget;
  const handoffTargetApproval = parsed?.kind === 'built_in'
    ? parsed.request.handoffTargetReplacementApproval ?? null
    : null;
  const handoffTargetActionArgs = parsed?.kind === 'built_in' ? parsed.request.actionArgs : null;
  const handoffTargetServerId = handoffTargetApproval?.serverId ?? approvalServerId;
  const handoffTargetMachineHomeDir = useServerScopedMachine(
    handoffTargetServerId,
    handoffTargetServerId ? handoffTargetApproval?.machineId ?? '' : '',
    readMachineHomeDir,
  );
  const handoffTargetMachineLabel = useServerScopedMachineLabel(
    handoffTargetServerId,
    handoffTargetServerId ? handoffTargetApproval?.machineId ?? '' : '',
  );
  const handoffTargetPresentation = React.useMemo(() => (
    handoffTargetApproval
      ? describeHandoffTargetApproval({
        approval: handoffTargetApproval,
        actionArgs: handoffTargetActionArgs,
        source: sessionContext
          ? {
              machineLabel: machineLabel ?? (machineId || null),
              pathLabel: sessionContext.workspace?.label ?? null,
            }
          : { ...readApprovalSessionEndpointLabels({ session, machine: null }), machineLabel: machineLabel ?? (machineId || null) },
        destination: {
          machineLabel: handoffTargetMachineLabel ?? handoffTargetApproval.machineId,
          pathLabel: formatPathRelativeToHome(handoffTargetApproval.canonicalRoot, handoffTargetMachineHomeDir ?? undefined),
        },
      })
      : null
  ), [handoffTargetApproval, handoffTargetActionArgs, handoffTargetMachineHomeDir, handoffTargetMachineLabel, machineLabel, machineId, session, sessionContext]);
  // Before checks holding this Action (05 S6/S8/S9) are read and answered as the transcript card does.
  const automaticChecks = readApprovalAutomaticChecksForRequest(
    parsed?.kind === 'target' || parsed?.kind === 'built_in' && parsed.request.v === 2 ? parsed.request : null,
  );
  // "Next time in this Session", as the request's card in that Session offers it.
  const sessionConsentChoice = useApprovalRequestSessionConsentChoice({
    artifactId: props.artifactId,
    request: parsed?.kind === 'built_in' || parsed?.kind === 'target' ? parsed.request : null,
    serverId: approvalServerId,
    askingSessionId,
    viewerOwnsSession: session?.access?.role === 'owner',
  });
  const question = readApprovalQuestionKey(props.artifactId, automaticChecks);
  const decide = React.useCallback<ApprovalReviewDecision>(
    async (decision, choice) => {
      const cancelingChecks = decision === 'cancel' && choice?.cancelingChecks === true;
      const runningApproved = approvedRun && decision === 'approve';
      if (!parsed || (!cancelingChecks && decisionInFlightRef.current)
        || (parsed.request.status !== 'open' && !runningApproved)) return;
      if (runningApproved && (!viewerMayDecide || approvalRouteUnavailable)) return;
      // Answering a shared check's consent is not approving the Action (D15), so the Action's withholding never gates it.
      const triggerConsent = decision === 'approve' ? choice?.triggerConsent : undefined;
      // Fails closed for a programmatic press too, not only for the dimmed control.
      if (decision === 'approve' && (computerDeleted || !triggerConsent && (approvalWithheld || secretPrompt || proposal?.approveWithheld))) return;

      // Only an answer the Home accepted is recorded. A decision that ends without one (its public link was not
      // confirmed) leaves the request open to answer again.
      let consentSave: Promise<void> | null = null;
      const recordAnswer: ApprovalDecisionOptions['onExecution'] = (execution, delivery) => {
        consentSave = saveConsentWithAnswer(sessionConsentChoice, decision, execution);
        setRecordedDecision(question, decision, delivery, execution?.ok === false);
      };

      try {
        if (!cancelingChecks) {
          decisionInFlightRef.current = true;
          setIsDeciding(true);
          setIsRetrying(runningApproved);
        }
        if (triggerConsent) {
          // The request stays open while its checks settle; the refreshed Artifact says what happens next.
          if (!await decideActionApproval('approve', { triggerConsent })) throw new Error('approval_decision_failed');
        } else if (parsed.kind === 'target' || runningApproved) {
          // The Action owner carries the deciding Account's signed authority to
          // the exact executor, including on another Account's Machine.
          if (!await decideActionApproval(decision, runningApproved ? undefined : { onExecution: recordAnswer })) return;
          await consentSave;
        } else {
          // An agent's window choice is approved with the exact window the person picked.
          if (decision === 'approve' && bindingChoice.needsChoiceBeforeApprove) {
            await bindingChoice.choose();
            return;
          }
          if (decision === 'approve' && !choice?.computer && computerChoice.needsChoiceBeforeApprove) {
            computerChoice.chooseTarget();
            return;
          }
          const options = proposal && decision !== 'cancel' ? proposal.decisionOptions(decision, choice)
            : decision === 'approve' ? { ...choice?.computer ?? computerChoice.decisionOptions, ...bindingChoice.decisionOptions } : undefined;
          if (!await decideActionApproval(decision, {
            ...options,
            onExecution: recordAnswer,
          })) {
            throw new Error('approval_decision_failed');
          }
          await consentSave;
        }
        await refreshArtifact({ joinInFlight: true, reuseLoadedAccessGrants: true });
      } catch (err) {
        const isStaleDecision = isApprovalDecisionStale(err);
        const hasSettledExecution = err instanceof ApprovalExecutionError;
        const isVersionConflict = !isStaleDecision && !hasSettledExecution
          && err instanceof Error && err.message.includes('modified by another client');
        const skip = triggerConsent?.decision === 'skip' ? triggerConsent : null;
        if (skip || parsed.kind === 'target' || isVersionConflict || isStaleDecision || hasSettledExecution) {
          try {
            const refreshed = await refreshArtifact(skip ? { fresh: true } : undefined);
            if (refreshed && triggerConsent && (skip || isStaleDecision)) {
              // The shared check can be skipped while the Action still waits for its own approval.
              const stored = approvalArtifactBodyMatchesHeaderV1(refreshed.header ?? {}, refreshed.body);
              // Both variants declare automatic checks in the schema used by the stored body reader.
              const automaticChecks = stored?.family === 'target_action' || (stored?.family === 'built_in' && stored.request.v === 2)
                ? stored.request.automaticChecks as ApprovalAutomaticChecksV1 | undefined
                : undefined;
              if (skip && automaticChecks) {
                const key = actionAutomationTriggerKeyV1(skip);
                if (automaticChecks.consents.some(
                  consent => consent.decision === 'skip' && actionAutomationTriggerKeyV1(consent) === key,
                )) return;
              }
              if (isStaleDecision && stored?.request.status === 'open') {
                alertApprovalFailure(err);
                return;
              }
            }
          } catch {
            // Keep the decision result while the Home projection catches up.
          }
        }
        if (isVersionConflict) Modal.alert(t('common.error'), err.message);
        else if (!isStaleDecision && !hasSettledExecution) alertApprovalFailure(err);
      } finally {
        if (!cancelingChecks) {
          decisionInFlightRef.current = false;
          setIsDeciding(false);
        }
      }
    },
    [approvalRouteUnavailable, approvalWithheld, approvedRun, bindingChoice, computerDeleted, secretPrompt, computerChoice, decideActionApproval, parsed, proposal, props.artifactId, question, refreshArtifact, replayRoute, requestedServerId, sessionConsentChoice, sessionId, setRecordedDecision, viewerMayDecide],
  );
  answerWithComputerChoice.current = options => { void decide('approve', { computer: options }); };

  const resultResend = useApprovalResultResend({
    artifactId: props.artifactId,
    request: parsed?.kind === 'built_in' || parsed?.kind === 'target' ? parsed.request : null,
    serverId: approvalServerId,
    delivery: (recordedAnswer?.artifactId === props.artifactId ? recordedAnswer.delivery : undefined)
      ?? (parsed?.kind === 'built_in' || parsed?.kind === 'target' ? readApprovalResultDelivery(parsed.request) : undefined),
    allowed: !homeUnavailable && !approvalRouteUnavailable && (!requesterConfirmation || requesterMayDecide),
    decide: decideActionApproval,
  });

  const requestTitle = useApprovalRequestTitle(
    readApprovalArtifactTitleInput(artifact, matchedBody, [sessionId]), approvalServerId ?? null);

  const decideChecks = React.useCallback(async (decision: 'approve' | 'reject' | 'cancel', options?: ApprovalDecisionOptions) => {
    // The review's decide alerts its own failures, so the controls never alert twice.
    await decide(decision, decision === 'cancel' ? { cancelingChecks: true }
      : options?.triggerConsent ? { triggerConsent: options.triggerConsent } : undefined);
    return true;
  }, [decide]);
  const checks = useApprovalAutomaticChecksControls({ checks: automaticChecks, decide: decideChecks,
    unavailable: approvalRouteUnavailable, isDeciding, setIsDeciding });
  const openRoute = React.useCallback((route: Href) => {
    if (props.onOpenRoute) props.onOpenRoute(route);
    else router.push(route);
  }, [props.onOpenRoute, router]);

  if (isLoading) return { kind: 'loading' as const };
  if (artifact?.isDecrypted === false) {
    return { kind: 'locked' as const, goBack, message: presentLockedArtifact(artifact).body ?? t('approvals.loadError') };
  }
  if (error || !parsed) {
    return { kind: 'error' as const, goBack, message: error || t('approvals.loadError'), diagnosticCode: loadErrorCode,
      homeUnavailableReason,
      retry: error ? () => { void refreshArtifact(); } : null };
  }

  // Only an open request shows a recorded answer; any later stored status is the newer fact.
  const answeredWhileOpen = parsed.request.status === 'open' && recordedAnswer?.question === question ? recordedAnswer.decision : null;
  // The same status projection the retained tab reads; a recorded answer applies only while open.
  const displayStatus = answeredWhileOpen === 'approve' ? 'approved'
    : answeredWhileOpen === 'reject' ? 'rejected'
        : answeredWhileOpen === 'cancel' ? 'canceled'
          : settledDisplayStatus ?? parsed.request.status;
  const requesterAccountId = readDirectApprovalRequesterAccountId(parsed.request, requesterSurface);
  const viewerScope = approvalAccountLifetime?.isCurrent() ? approvalAccountLifetime.scope : null;
  const viewerDecision = readApprovalRequestViewerDecision(requesterAccountId, viewerScope?.accountId);
  const checksDecision = checks.decision;
  const override = checksDecision?.kind === 'override';
  const pendingDecisionStatus = displayStatus === 'open' && (!checksDecision || override) && (!requesterConfirmation || requesterMayDecide)
    ? viewerDecision.statusLabel : undefined;
  const statusLabel = pendingDecisionStatus ?? formatApprovalStatusLabel(displayStatus);
  // The result's delivery is the receipt's own fact, said in the Session ask-record words; a delivered result stays quiet.
  // A person who sent it again reads that it arrived.
  const deliveryReceipt = presentApprovalResultDelivery(resultResend.delivery, { computerGone: resultResend.computerGone, unrecorded: resultResend.unrecorded,
    sayDelivered: resultResend.resent || parsed.request.status === 'failed' || parsed.request.status === 'outcome_unknown' });
  const deliveryFailure = deliveryReceipt?.failure ?? null;
  const executionFailureResult = builtInExecutionFailure ?? (parsed.kind === 'target'
    && (parsed.request.status === 'failed' || parsed.request.status === 'outcome_unknown')
    ? readApprovalExecutionFailure(parsed.request) : null);
  // The readable reason leads; its typed code waits in the technical disclosure.
  const executionFailure = executionFailureResult
    ? presentRecordedApprovalFailure(executionFailureResult)
    : null;
  // The same outcome the composer card reads, so one failed request names itself alike on both.
  const failureOutcome = parsed.kind === 'built_in' && builtInExecutionFailure
    ? presentApprovalFailureOutcome(parsed.request, builtInExecutionFailure) : null;
  const failureTechnicalDetails = [
    ...(failureOutcome?.technicalDetails ?? (executionFailureResult && executionFailure?.code
      ? presentActionExecutionFailure(executionFailureResult, executionFailure.reason, { closedCodesOnly: true }).technicalDetails
      : [])),
    ...(deliveryFailure?.technicalDetails.map(line => ({ ...line, key: `delivery-${line.key}` })) ?? []),
  ];
  // A confidential entry that did not happen is said here, from its durable record, in the entry's own words.
  const recordedFill = parsed.kind === 'built_in' ? readConfidentialFillSettlement(parsed.request) : null;
  const fillNotEntered = recordedFill !== null && recordedFill.status !== 'filled';
  const fillOutcome = fillNotEntered && recordedFill.status !== 'canceled' ? resolveConfidentialFillOutcome(recordedFill) : null;
  // The shared outcome owns the summary: executor prose already sits in Technical details, so it never
  // leads here; "no reason" is said only when nothing was recorded.
  const failureSummary = executionFailure === null ? undefined : failureOutcome
    ? failureOutcome.reason ?? (failureOutcome.message === null ? t('approvals.failureNoReason') : undefined)
    : executionFailure.reason;
  const failureStatement = fillNotEntered
    ? fillOutcome ? joinHappierFacts(fillOutcome.title, fillOutcome.detail) : undefined
    : readApprovalAutomaticChecksCarryRefusal(automaticChecks) ? undefined : failureSummary;
  // Executed alone would read as "a credit was spent" when the provider spent none.
  const settledStatement = parsed.kind === 'built_in' && parsed.request.actionId === SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1.consumeResetCredit
    && parsed.request.execution?.ok === true && isResetCreditNotUsed(parsed.request.execution.result)
    ? t('session.usageLimitRecovery.resetCreditNotUsed') : undefined;
  // True while it runs and after the App that runs it was closed: this page cannot tell the two apart.
  const runningStatement = !decidingHere && runsInApprovingApp(parsed.request) ? t('approvals.runsInApprovingApp') : undefined;
  // One Technical details disclosure per page: the failure's code joins the arguments' own lines when
  // the Details card is shown, and otherwise sits with the failure.
  const failureCodeInDetails = Boolean((executionFailure?.code || deliveryFailure) && shownActionFields && shownActionFields.rows.length > 0
    && !confidentialAction && !proposal && !projectCommand && !deploymentReview && !computerAction && !docEditProposal);
  // Only human-facing facts belong in page chrome. Target requests retain their
  // Action name in summary; qualified ids and source custody are routing evidence.
  const headerFacts: PageHeaderMetaFact[] = [];
  // The one title rule shared with the Inbox row: no raw ids, a disclosure after the first line.
  const actionValue = requestTitle.actionTitle ?? requestTitle.title;
  const previewSummary = parsed.kind === 'built_in' ? readApprovalPreviewSummary(parsed.request.preview, parsed.request) : null;
  // The Action row names the Action only when the title has not already said it.
  const showActionRow = actionValue !== requestTitle.title;

  // A deploy's title already says what is asked, so while it waits its status follows the facts (lab d3);
  // a settled or failed request keeps its outcome first.
  // A confidential entry waiting for its credential is likewise decided by its own form, not by "Pending".
  const statusFollowsFacts = (deploymentDecision !== null || confidentialApproval !== null || confidentialInputs !== null)
    && parsed.request.status === 'open';
  const open = parsed.request.status === 'open' && !answeredWhileOpen;
  const settingsRestoreConflict = parsed.kind === 'built_in' ? readAccountSettingsHistoryRestoreApprovalConflict(parsed.request) : undefined;
  const requestNotice = Boolean(settledStatement || runningStatement || fillOutcome || deliveryFailure || executionFailure || settingsRestoreConflict
    || computerNotice || (cannotRun && parsed.request.status === 'open') || approvalRouteUnavailable);
  const previewShown = parsed.kind === 'built_in' && Boolean(previewSummary) && !deploymentDecision && !computerAction;
  // A request with nothing else to say reads its status as one header fact, not a section of one row, while it waits and
  // after it settles, so Executed or Declined replaces Pending in place (DESIGN-ACCEPT-7 NF-24). A settled request whose
  // delivery or accepted operation has its own row keeps the section.
  const settledRows = Boolean(deliveryReceipt) || (parsed.kind === 'built_in'
    && (readBrowserOpenAcceptance(parsed.request) !== null || readApprovalAcceptedOperationId(parsed.request) !== null));
  // Every settled page names its status under the title, Executed and Not run as Canceled and Declined do (NF-24);
  // a notice (why it failed, why it cannot run) keeps its own row in the Request section beneath.
  const statusInHeader = (open || parsed.request.status !== 'open') && !showActionRow && !previewShown
    && !statusFollowsFacts && !settledRows;
  if (statusInHeader) headerFacts.unshift({ key: 'status', text: statusLabel, testID: 'approvals.status' });
  const requestGroup = (
    <ItemGroup
      title={t('detailPages.approval.requestTitle')}
      description={t('detailPages.approval.requestDescription')}
    >
      {/* A family presenter (deploy, Computer) says what is asked; the Action's generic summary would lead with agent-facing text. */}
      {parsed.kind === 'built_in' && previewShown ? (
        <SectionContentRow testID="approvals.preview">
          <ApprovalPreviewSummary preview={parsed.request.preview} request={parsed.request} serverId={approvalServerId} />
        </SectionContentRow>
      ) : null}
      {showActionRow ? (
        <Item
          testID="approvals.action"
          title={t('approvals.fieldAction')}
          subtitle={actionValue}
          subtitleLines={0}
          mode="info"
          showChevron={false}
        />
      ) : null}
      <Item
        testID="approvals.status"
        title={t('approvals.fieldStatus')}
        // Said once: the header carries it when it can.
        detail={statusInHeader ? undefined : statusLabel}
        // One failure statement: why it failed (or, for an unknown outcome, what to do) is the Status row's own line,
        // before where its result went. A before check's refusal says its reason in the checks block, once
        // (lab wait-v-arefused); the page title already names what failed, so no "Couldn't finish" row repeats it.
        subtitle={computerNotice?.text ?? failureStatement ?? settingsRestoreConflict ?? settledStatement ?? runningStatement}
        subtitleLines={0}
        // A failed request reads in the failure role; every other status stays quiet.
        detailStyle={displayStatus === 'failed' ? { color: theme.colors.state.danger.textForeground } : undefined}
        mode="info"
        showChevron={false}
      />
      {deliveryReceipt ? (
        <Item testID="approvals.result-delivery" title={t('runs.delivery.title')}
          detail={deliveryReceipt.detail} subtitle={deliveryReceipt.subtitle}
          subtitleLines={0} mode="info" showChevron={false}
          rightElement={resultResend.sendAgain ? (
            <RoundButton testID="approvals.result-send-again" size="small" display="secondary"
              title={t('session.pendingMessages.actions.sendAgain')} loading={resultResend.sending}
              disabled={resultResend.sending} onPress={resultResend.sendAgain} />
          ) : undefined} />
      ) : null}
      {/* Executed means the open was accepted; the bound operation says whether the page opened. */}
      {parsed.kind === 'built_in' ? (
        <BrowserOpenOperationStatusRow request={parsed.request} serverId={approvalServerId} testID="approvals.browser-open" />
      ) : null}
      {/* Likewise a detached operation (a managed Create or Delete): Executed admitted it; its row says how it went. */}
      {parsed.kind === 'built_in' ? (
        <ApprovalAcceptedOperationStatusRow request={parsed.request} serverId={approvalServerId} testID="approvals.operation" />
      ) : null}
      {/* A start that failed after its computer was made: the computer stays, and this leads to where it can be deleted. */}
      {parsed.kind === 'built_in' ? (
        <ApprovalLeftMachineRow request={parsed.request} serverId={approvalServerId} testID="approvals.left-machine" />
      ) : null}
      {/* The one disclosure for the failure's and the delivery's codes closes the facts it explains. */}
      {(executionFailure?.code || deliveryFailure) && !failureCodeInDetails ? (
        <ApprovalTechnicalDetails
          lines={failureTechnicalDetails}
        />
      ) : null}
      {cannotRun && !computerDeleted && parsed.request.status === 'open' ? (
        <Item
          testID="approvals.cannot-run"
          title={t('approvals.cannotRunTitle')}
          subtitle={cannotRun}
          subtitleLines={0}
          mode="info"
          showChevron={false}
        />
      ) : null}
      {/* A request for a secret names its cause beside its own decision. */}
      {approvalRouteUnavailable && !confidentialPrompt ? (
        <Item
          testID="approvals.home-unavailable"
          title={t('detailPages.approval.homeUnavailableTitle')}
          subtitle={t('actionConfirmations.homeUnavailable')}
          subtitleLines={0}
          mode="info"
          showChevron={false}
        />
      ) : null}
    </ItemGroup>
  );

  const approveDisabled = isDeciding || approvalWithheld || approvalRouteUnavailable || Boolean(proposal?.approveWithheld);
  // Why Approve is off, in the words its hint uses; a host that shows no button says the same thing.
  const approveWithheldReason = approvalRouteUnavailable ? t('actionConfirmations.homeUnavailable')
    : approvalWithheld ? readApprovalWithheldHint(approveAdmission) : null;
  // Cancel request withdraws it. Decline records a rejection. Neither runs the Action.
  // While before checks hold the Action, the same bar answers them as the transcript card does: a shared check's
  // consent (Allow · Skip, Allow only where this Account may author it) and Cancel for a running check.
  // After a failed check, the person is answering the original Action approval.
  const consent = checksDecision?.kind === 'consent';
  const checking = checksDecision?.kind === 'checking';
  const cancellation = viewerDecision.decision === 'cancel' ? viewerDecision : null;
  const withdrawal = !consent && !checking && (override || !projectCommand) ? cancellation : null;
  // The first attempt of an answer given here says nothing about a retry until it comes back.
  const decisionBar = approvedRun && viewerMayDecide && (!(isDeciding || decidingHere) || isRetrying) ? (
    <ApprovalDecisionBar testID="approvals.actions" busy={isDeciding}
      destructive={targetPresentation.decision?.destructive === true}
      irreversible={targetPresentation.irreversible}
      note={approveWithheldReason ?? t('approvals.approvedNotStarted')} noteTestID="approvals.not-run"
      approve={{ testID: 'approvals.retry', label: t('common.retry'), disabled: approveDisabled,
        accessibilityHint: approveWithheldReason ?? undefined, onPress: () => decide('approve') }} />
  ) : parsed.request.status === 'open' && !answeredWhileOpen && !confidentialApproval && !confidentialInputs && !commandSecretRequest
    && viewerMayDecide ? (
    <ApprovalDecisionBar testID="approvals.actions" busy={(checking ? checks.isCancellingChecks : isDeciding) && !homeUnavailable}
      destructive={targetPresentation.decision?.destructive === true && !consent && !checking}
      irreversible={(review?.irreversible === true || targetPresentation.irreversible) && !confidentialAction && !consent && !checking}
      // A name still loading is already said on its row; a line that comes and goes here would move the buttons.
      note={!consent && !checking && approveDisabled && !subjectResolving ? approveWithheldReason : null}
      noteTestID="approvals.approve-disabled-note"
      layout={compactViewport || handoffTargetPresentation ? 'stacked' : 'inline'}
      approve={computerDeleted || invocationUnavailable || checking ? undefined : consent ? (canAllow ? {
        testID: 'approvals.approve', label: t('workflows.triggers.checks.allow'),
        disabled: isDeciding || approvalRouteUnavailable,
        onPress: () => { void checks.answerConsent('allow'); },
      } : undefined) : !confidentialAction ? {
        testID: 'approvals.approve', label: override ? t('workflows.triggers.checks.approveAnyway')
          : handoffTargetPresentation?.decisionLabel ?? projectCommandDecisions?.approve ?? deploymentDecision?.approve ?? proposalLabels?.approve
          ?? discussionDraftDecisions?.approve ?? targetPresentation.decision?.confirmLabel ?? review?.approveVerb ?? undefined,
        disabled: approveDisabled,
        accessibilityHint: approveWithheldReason ?? undefined,
        onPress: () => decide('approve'),
      } : undefined}
      dismiss={checking ? { testID: 'approvals.cancel', label: t('workflows.triggers.checks.cancel'),
        disabled: checks.cancelDisabled, onPress: () => { void checks.cancelChecks(); } } : undefined}
      reject={withdrawal ? { testID: 'approvals.cancel', label: withdrawal.label, accessibilityHint: withdrawal.accessibilityHint,
        disabled: isDeciding, onPress: () => { void decide('cancel'); } } : checking ? undefined
        : consent ? { testID: 'approvals.reject', label: t('workflows.triggers.checks.skip'),
        disabled: isDeciding || approvalRouteUnavailable,
        accessibilityHint: approvalRouteUnavailable ? t('actionConfirmations.homeUnavailable') : undefined,
        onPress: () => { void checks.answerConsent('skip'); } } : { testID: 'approvals.reject',
        label: override ? viewerDecision.label
          : projectCommandDecisions?.reject ?? proposalLabels?.reject ?? discussionDraftDecisions?.reject
            ?? (viewerDecision.decision === 'reject' ? viewerDecision.label : undefined),
        disabled: isDeciding || approvalRouteUnavailable,
        accessibilityHint: approvalRouteUnavailable ? t('actionConfirmations.homeUnavailable') : undefined,
        onPress: () => decide('reject') }} />
  ) : null;
  // An Agent enable request answers "Always in <place>" through its own controller, so it offers no Session row.
  const sessionConsent = !approvedRun && !capabilityEnable && (decisionBar || sessionConsentChoice.saveFailed) ? (
    <ApprovalSessionConsentRow choice={sessionConsentChoice} open={Boolean(decisionBar) && !consent && !checking && !override}
      agentLabel={describeApprovalAgent(parsed.request.createdBy.agentId)} actionTitle={actionValue}
      disabled={isDeciding || approveDisabled} />
  ) : null;
  const capabilityDecisions = capabilityEnable && parsed.kind === 'built_in' && artifact && sessionId ? (
    <ItemGroup surface="none">
      <CapabilityEnableDetailsDecisions artifact={artifact} approval={parsed.request} sessionId={sessionId}
        serverId={approvalServerId ?? null} disabled={isDeciding || approvalRouteUnavailable}
        onDismiss={cancellation ? () => { void decide('cancel'); } : undefined} />
    </ItemGroup>
  ) : null;
  // The decision follows what is decided, before who asked: Request and Requested by never stand in its way.
  const decision = capabilityDecisions ?? (decisionBar && !compactViewport
    ? <ItemGroup surface="none">{decisionBar}</ItemGroup> : null);

  // What is decided, in the family's own presenter; both chromes show it whole.
  const sections = (
    <>
        {automaticChecks && readApprovalAutomaticChecksShown(automaticChecks) ? (
          // The checks panel is its own block: no sheet around it (NF-32).
          <ItemGroup surface="none" header="none">
            <SectionContentRow testID="approvals.automatic-checks-row">
              <ApprovalAutomaticChecks checks={automaticChecks} actionTitle={actionValue} serverId={approvalServerId ?? null}
                canAllow={canAllow} automaticCheckSkips={automaticCheckSkips}
                requestedByAgent={isApprovalAgentRequester(requesterSurface, parsed.request.createdBy.agentId)}
                automaticChecksExecutionAccountName={automaticChecksExecutionAccountName}
                failureReason={failureSummary ?? null}
                accountLifetime={approvalAccountLifetime}
                onOpenRoute={openRoute} testID="approvals.automatic-checks" />
            </SectionContentRow>
          </ItemGroup>
        ) : null}
        {parsed.kind === 'built_in' ? <ApprovalReviewFacts
          actionId={parsed.request.actionId} actionArgs={parsed.request.actionArgs} preview={parsed.request.preview}
          execution={parsed.request.execution}
          status={parsed.request.status} serverId={approvalServerId} testID="approvals" summaryPlacement="host"
          artifactId={props.artifactId}
          decided={parsed.request.status !== 'open' || answeredWhileOpen !== null}
          computer={computerAction} onChooseComputerTarget={chooseComputerTarget}
          handoffTarget={handoffTargetPresentation ? <ItemGroup title={t('sessionHandoff.targetApproval.title')}><SectionContentRow>
            <HandoffTargetConsequencesCard presentation={handoffTargetPresentation} />
          </SectionContentRow></ItemGroup> : null}
          resourceProposal={proposal && proposalLabels ? <ItemGroup title={proposalLabels.title} clipContent>
            <ResourceProposalBody controller={proposal} decisionsAvailable={!approvalRouteUnavailable}
              arrive={false} onApproveKeepingUndo={computerDeleted ? undefined : () => { void decide('approve', { keepUndo: true }); }}
              testID="approvals.resource-proposal" />
          </ItemGroup> : null}
          fields={shownActionFields && !statedByPrivateEntry ? { presentation: shownActionFields, request: parsed.request,
            homeAccountSubject: requestTitle.homeAccountSubject,
            anatomy: 'page', serverId: approvalServerId, homeIdentity: approvalHomeKnown ? undefined : approvalOriginHomeId || undefined,
            failureTechnicalDetails: failureCodeInDetails ? failureTechnicalDetails : undefined } : null}
        /> : shownActionFields && !statedByPrivateEntry ? <ActionApprovalFieldsCard presentation={shownActionFields} databaseTarget={databaseTarget} anatomy="page"
          serverId={approvalServerId} homeIdentity={approvalHomeKnown ? undefined : approvalOriginHomeId || undefined}
          failureTechnicalDetails={failureCodeInDetails ? failureTechnicalDetails : undefined} /> : null}

    </>
  );
  const workspaceSyncReview = approvedWorkspaceSyncResolution ? (
    <ItemGroup surface="none">
      <View testID="workspace-sync-approved-review">
        <WorkspaceSyncConflictDetailsView
          embedded
          approvedRequest={approvedWorkspaceSyncResolution}
          reportedOutcome={reportedWorkspaceSyncOutcome ?? undefined}
          resource={{ kind: 'workspaceSyncConflicts',
            hubWorkspaceRefId: approvedWorkspaceSyncResolution.hubWorkspaceRefId,
            workspaceRefId: approvedWorkspaceSyncResolution.source.workspaceRefId,
            controllerMachineId: approvedWorkspaceSyncResolution.controllerMachineId,
            serverId: approvalServerId,
            initialPath: approvedWorkspaceSyncResolution.path }}
        />
      </View>
    </ItemGroup>
  ) : null;
  const requesterContext = (
    <ApprovalSessionContextCard
      session={session}
      sessionName={requesterName}
      machineLabel={machineLabel}
      serverId={approvalServerId}
      context={sessionContext}
      contextFacts={sessionContextFacts}
      homeName={approvalHomeName}
      // A Home this device knows but that has no name is "This Home", never its address. A Home it does
      // not know (or can no longer route to) cannot be named, so its exact identity waits in Technical details.
      homeDisplayId={approvalHomeKnown ? t('settingsAccount.thisHomeTitle') : null}
      requesterSessionId={askingSessionId}
      requesterStatus={requesterStatus}
      requesterAgentId={parsed.request.createdBy.agentId ?? null}
      requesterAccountId={causingAccountId ?? requesterAccountId}
      requesterAccountActor={causingAccount.value}
      requesterSurface={requesterSurface}
      workflowRun={askingWorkflowRun ? { name: askingWorkflowRun.name,
        open: () => openRoute(createWorkflowRunRoute(askingWorkflowRun.runId, approvalServerId)) } : null}
      requestedByGuard={isHappierGuardApproval(parsed?.request ?? null, parsed?.kind === 'built_in')}
    />
  );
  const requesterConfirmationSection = requesterConfirmation ? (
    <ApprovalRequesterConfirmationSection
      subject={requesterConfirmation}
      actionId={parsed.kind === 'built_in' ? parsed.request.actionId
        : parsed.kind === 'target' ? parsed.request.qualifiedActionId : undefined}
      serverId={approvalServerId}
      requesterAccountActor={requesterAccountActor}
      decidingAccountActor={decidingAccountActor}
      open={parsed.request.status === 'open' && !answeredWhileOpen}
      operationCredentialUses={requesterOperationCredentialUses}
      decision={parsed.request.decision
        ? { kind: parsed.request.decision.kind, decidingAccountId }
        : null}
    />
  ) : null;
  const confidential = presentedConfidentialPrompt ? <ConfidentialSecretApproval key={confidentialReviewKey} artifactId={props.artifactId}
        approval={presentedConfidentialPrompt} serverId={approvalServerId} isOpen={parsed.request.status === 'open' && !answeredWhileOpen}
        outcomeRecorded={fillNotEntered}
        blocked={approvalRouteUnavailable ? approvalHomeBlock : props.confidentialTray?.blocked ?? null}
        isDeciding={isDeciding} onDecision={decide} tray={props.confidentialTray} /> : null;

  const reasonRequest = parsed.kind === 'built_in' ? (parsed.request.v === 2 ? parsed.request : null) : parsed.request;
  const reasonOrigin = open ? reasonRequest?.executionOriginV1 : undefined;
  const workflowReason = reasonOrigin?.approvalProfileSource !== undefined
    ? <WorkflowApprovalReason testID="approvals.reason"
    origin={reasonOrigin} serverId={approvalServerId} onNavigate={(href) => openRoute(href as Href)} /> : null;

  return {
    kind: 'ready' as const,
    // A Computer ask is titled by its host-stamped act, never by the agent's own summary (lab computer CSp).
    // A reviewed deploy's decision is the request's own title (its tab and Inbox row read the same one).
    title: projectCommandTitle ?? (computerAction ? readComputerActLine(computerAction) : null)
      ?? targetPresentation.title ?? (requestTitle.title || t('approvals.untitled')),
    description: (parsed.request.status === 'open' ? deploymentDecision?.description : undefined) ?? targetPresentation.detail ?? (parsed.kind === 'target' && parsed.request.detail
      ? parsed.request.detail
      : requestTitle.detail ?? undefined),
    headerFacts,
    /** Why a waiting Workflow request asks, when its Run recorded it. */
    workflowReason,
    /** Still waiting for this person's answer (an answer recorded here counts as given). */
    open,
    /** The request group says something beyond its status: a failure, why it cannot run, or an unreachable Home. */
    requestNotice,
    requestGroup: statusInHeader && !requestNotice ? null : requestGroup, statusFollowsFacts, sections, decision, decisionBar, capabilityDecisions, compactViewport,
    workspaceSyncReview, requesterContext, requesterConfirmationSection, confidential,
    /** "Next time in this Session", placed right above the decision by each host. */
    sessionConsent,
    /** The parsed request this review reads, for a host that presents its facts in its own words. */
    request: parsed.request,
    /** Automatic-check progress and Run references belong to this existing request. */
    automaticChecks,
    /** Viewer-local consent permission from the existing exact-Home reader. */
    canAllow,
    /** Shared-check recovery facts from the held Artifact, preserving unknown producer notices. */
    automaticCheckSkips,
    automaticChecksExecutionAccountName,
    /** The status the page names (an answer recorded here counts) and, when its effect failed, why. */
    displayStatus, executionFailure,
    pendingOverrideStatus: override ? pendingDecisionStatus : undefined,
    /** The host can offer ordinary one-press approval without answering a check. */
    approvable: !computerDeleted && !approvedRun && Boolean(decisionBar) && !secretPrompt && !approveDisabled && checksDecision === null,
    /** Why the host leaves ordinary approval for Review, if there is a reason to show. */
    approveWithheldReason: approveWithheldReason ?? (override
      ? t('workflows.triggers.checks.overrideTitle', { workflow: t('workflows.triggers.checks.aCheckLead') }) : null),
    /** Waits for the one person who asked (C7); a host deciding several requests at once leaves it out. */
    awaitsRequester: requesterConfirmation !== null,
    /** The one decision controller, for a host that presents the decision in its own chrome. */
    decide,
  };
}
