import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { useRouter } from 'expo-router';
import { joinHappierFacts } from '@happier-dev/plugin-ui/presentation';
import { isDeploymentBackupEvidenceActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { isMachineSetupOperationActionIdV1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import type { TriageFailureSubjectV1 } from '@happier-dev/triage-protocol/v1';
import { FailureInvestigationActions } from '@/components/inbox/detail/FailureInvestigationActions';
import { SectionContentRow } from '@/components/ui/lists/SectionContentRow';
import { CodeBlockView } from '@/components/ui/code/blocks/CodeBlockView';

import type { CustomModalInjectedProps } from '@/modal';
import { Text } from '@/components/ui/text/Text';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { CountedDisclosureItem } from '@/components/ui/lists/CountedDisclosureItem';
import { AttentionBanner } from '@/components/ui/lists/AttentionBanner';
import { Icon } from '@/components/ui/icons/Icon';
import { ActivitySpinner } from '@/components/ui/feedback/ActivitySpinner';
import { PROJECT_STARTER_CREATE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/projectStartersActionIdsV1';
import { readStarterCreateOutcome } from '@/components/projects/starters/newAppDraft';
import { useOpenNewApp } from '@/components/projects/starters/newAppPresentation';
import { ProjectSetupConsentReviewCard } from '@/components/projects/projectSetup/ProjectSetupSessionReview';
import { useServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { useActionOperation, useFailedActionOperationAttempts, useMachineSetupRunActionOperation } from '@/sync/domains/actionOperations/useActionOperations';
import { actionOperationAddress } from '@/sync/domains/actionOperations/qualifiedActionOperation';
import {
  useServerScopedMachine,
  useSessionListRenderableWithServerScope,
} from '@/sync/domains/state/storage';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { createActivitySurfaceSessionRoute } from '@/activity/actions/activitySurfaceTargets';
import { isActionOperationTerminal } from '@/sync/domains/actionOperations/actionOperationStore';
import { acknowledgeActionOperationPresented } from '@/sync/domains/actionOperations/acknowledgeActionOperationPresented';
import { useActionOperationTitle } from './useActionOperationTitle';
import { t } from '@/text';
import { getMachineDisplayName } from '@/utils/sessions/machineDisplayNames';
import { getServerProfileById } from '@/sync/domains/server/serverProfiles';
import { useServerProfilesGeneration } from '@/hooks/server/useServerProfilesGeneration';
import { useSessionAudienceContext } from '@/hooks/teams/useSessionAudienceContext';
import { sessionAddressKey } from '@/sync/domains/session/sessionAddress';
import { useSessionListHomeObservations, useWorkspaceRefsSelector } from '@/sync/store/hooks';
import { resolveWorkspaceRefDisplayName } from '@/components/projects/resolveWorkspaceRefDisplayName';
import { resolveWorkspacePathBasenameV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import { useManagedMachineName } from '@/components/approvals/approvalReferenceReading';
import { useOpenExecutionRunDetails } from '@/components/sessions/runs/useOpenExecutionRunDetails';
import { TechnicalDetailsDisclosure } from '@/components/ui/lists/TechnicalDetailsDisclosure';

import {
  describeActionOperationStatusLabel,
  formatActionOperationAge,
  readActionOperationDestinationSessionId,
  readActionOperationDestinationServerId,
  readActionOperationPluginIdentity,
  resolveActionOperationStatus,
} from './actionOperationPresentation';
import {
  presentFailure,
  projectActionOperationDetail,
  readActionOperationOutputAttachment,
  type ActionOperationDetailField,
  type ActionOperationDetailProjection,
} from './actionOperationDetailPresentation';
import { resumeActionOperationHandoff } from './resumeActionOperationHandoff';
import { ActionOperationDetailControls } from './ActionOperationDetailControls';
import { ActionOperationRecoveryButton } from './ActionOperationRecoveryButton';
import { OpenDeploymentBackupsButton } from './OpenDeploymentBackupsButton';
import {
  AgentIsolationRecovery,
  AgentIsolationReview,
} from './AgentIsolationReview';
import {
  isAgentIsolationOutcomeUnknown,
  useAgentIsolationRecovery,
} from './useAgentIsolationRecovery';
import { ProjectCommandOutputPane } from './ProjectCommandOutputPane';
import { MachineSetupStepsChecklist } from './MachineSetupStepsChecklist';
import { MachineFirewallRecovery } from '@/components/machines/security/network/MachineFirewallRecovery';
import { projectActionOperationSourceContext } from './actionOperationSourceContext';
import { useSessionRecordingVisibility } from '@/hooks/session/useSessionListRecordingPrivacy';
import { ActionOperationSudoQuestion } from './ActionOperationSudoQuestion';
import { ActionOperationSshQuestion } from './ActionOperationSshQuestion';
import { readActionOperationSudoPrompt, readCombinedMachineSetupRunId } from '@/sync/domains/actionOperations/actionOperationSelectors';
import { readManagedInstallationPromptSnapshot } from '@/sync/domains/actionOperations/managedMachineOperation';

function translateDetailField(field: ActionOperationDetailField): string {
  switch (field.id) {
    case 'strategy':
      return t('inbox.actionOperations.detailFields.strategy');
    case 'result':
      return t('inbox.actionOperations.detailFields.result');
    case 'session':
      return t('inbox.actionOperations.detailFields.createdSession');
    case 'phase':
      return t('inbox.actionOperations.detailFields.phase');
    case 'reference':
      return t('inbox.actionOperations.reference');
  }
}

function translateDetailFieldValue(
  field: ActionOperationDetailField,
  kind: ActionOperationDetailProjection['kind'],
): string {
  if (field.id === 'strategy') {
    switch (field.value) {
      case 'native':
        return t('inbox.actionOperations.forkStrategies.native');
      case 'provider_native':
        return t('inbox.actionOperations.forkStrategies.providerNative');
      case 'acp_fork_latest':
        return t('inbox.actionOperations.forkStrategies.acpNative');
      case 'replay':
        return t('inbox.actionOperations.forkStrategies.replay');
      case 'auto':
        return t('inbox.actionOperations.forkStrategies.auto');
    }
  }
  if (field.id === 'result' && kind === 'spawn') {
    if (field.value === 'created')
      return t('inbox.actionOperations.spawnResults.created');
    if (field.value === 'rejoined')
      return t('inbox.actionOperations.spawnResults.rejoined');
  }
  if (
    field.id === 'result' &&
    kind === 'handoff' &&
    field.value === 'completed'
  ) {
    return t('inbox.actionOperations.handoffResults.completed');
  }
  return field.value;
}

function translateRecovery(
  detail: ActionOperationDetailProjection,
): string | null {
  switch (detail.recovery?.kind) {
    case 'fork_lineage':
      return t('inbox.actionOperations.recovery.forkLineage');
    case 'spawn_custody':
      return t('inbox.actionOperations.recovery.spawnCustody');
    case 'handoff':
      return t('inbox.actionOperations.recovery.handoff', {
        actions: detail.recovery.actions.join(', '),
      });
    case undefined:
      return null;
  }
}

function describeProjectCommandPurpose(
  purpose: 'setup' | 'teardown' | 'script' | 'exec',
): string {
  switch (purpose) {
    case 'setup':
      return t('projects.scripts.output.purpose.setup');
    case 'teardown':
      return t('projects.scripts.output.purpose.teardown');
    case 'exec':
      return t('projects.scripts.output.purpose.exec');
    case 'script':
      return t('projects.scripts.output.purpose.script');
  }
}

export type ActionOperationDetailModalProps = CustomModalInjectedProps &
  Readonly<{
    serverId: string | null;
    operationId: string;
  }>;

function selectMachineDisplayName(machine: Machine | null): string | null {
  return getMachineDisplayName(machine);
}

export const ActionOperationDetailModal = React.memo(
  function ActionOperationDetailModal(props: ActionOperationDetailModalProps) {
    const { theme } = useUnistyles();
    const router = useRouter();
    const openNewApp = useOpenNewApp();
    const openRunDetails = useOpenExecutionRunDetails();
    useServerProfilesGeneration();
    const operation = useActionOperation(
      actionOperationAddress(props.serverId, props.operationId),
    );
    // The Inbox folds a work item's repeated failures into one row; its detail lists each attempt.
    const attempts = useFailedActionOperationAttempts(
      props.serverId ? actionOperationAddress(props.serverId, props.operationId) : null,
    );
    const isRecordingVisible = useSessionRecordingVisibility();
    const isolationCheck = useAgentIsolationRecovery(operation);
    const sessionId = operation?.snapshot.scope.sessionId ?? null;
    const exactServerId = operation?.serverId ?? null;
    const starterResult = operation?.snapshotComplete && operation.snapshot.actionId === PROJECT_STARTER_CREATE_ACTION_ID_V1
      ? operation.snapshot.result : undefined;
    const observedSnapshot = operation?.snapshot;
    const combinedSetupRunId = observedSnapshot && !isActionOperationTerminal(observedSnapshot.state)
      ? readCombinedMachineSetupRunId(observedSnapshot) : undefined;
    const { binding: operationBinding } = useServerCredentialAccountScopeBinding(
      observedSnapshot?.setupReview || starterResult !== undefined || combinedSetupRunId ? exactServerId : null,
    );
    const operationScope = operationBinding?.isCurrent()
      && operationBinding.accountId === operation?.snapshot.scope.accountId ? operationBinding.scope : null;
    const nativeSetupOperation = useMachineSetupRunActionOperation(combinedSetupRunId && operationScope
      && observedSnapshot?.scope.machineId ? {
        serverId: exactServerId,
        accountId: operationScope.accountId,
        machineId: observedSnapshot.scope.machineId,
        runId: combinedSetupRunId,
      } : null);
    const setupReviewScope = operation?.snapshot.setupReview ? operationScope : null;
    const starterOutcome = operationScope && starterResult !== undefined ? readStarterCreateOutcome(starterResult) : null;
    const starterReceipt = operationScope && (starterOutcome?.kind === 'created' || starterOutcome?.kind === 'outcomeUnknown')
      ? { scope: operationScope, outcome: starterOutcome } : null;
    // An open setup review is the one decision this operation waits on: it leads, named after its project, and
    // nothing above it restates the status or the Machine its question already names.
    const reviewLeads = Boolean(operation?.snapshot.setupReview && setupReviewScope);
    const reviewWorkspace = reviewLeads && operation?.snapshot.domainRef?.kind === 'projectCommand'
      ? operation.snapshot.domainRef.sourceWorkspace ?? null : null;
    const reviewWorkspaceRef = useWorkspaceRefsSelector(React.useCallback((refs) => reviewWorkspace
      ? refs.find((ref) => ref.id === reviewWorkspace.workspaceId) ?? null : null, [reviewWorkspace?.workspaceId]));
    const reviewProject = reviewWorkspaceRef ? resolveWorkspaceRefDisplayName(reviewWorkspaceRef)
      : reviewWorkspace ? resolveWorkspacePathBasenameV1(reviewWorkspace.rootPath) ?? null : null;
    const session = useSessionListRenderableWithServerScope(
      exactServerId,
      exactServerId && sessionId ? sessionId : '',
    );
    const projectCommandRef = operation
      ? readActionOperationOutputAttachment(operation.snapshot)
      : null;
    const machineName = useServerScopedMachine(
      projectCommandRef?.serverId ?? exactServerId,
      projectCommandRef?.machineId ??
        (exactServerId ? (operation?.snapshot.scope.machineId ?? '') : ''),
      selectMachineDisplayName,
    );
    const sessionAddresses = React.useMemo(
      () =>
        exactServerId && sessionId
          ? [{ serverId: exactServerId, sessionId }]
          : [],
      [exactServerId, sessionId],
    );
    const audienceContext = useSessionAudienceContext(sessionAddresses);
    const homeObservations = useSessionListHomeObservations();
    const projectCommandMachineName = projectCommandRef ? machineName : null;
    // A managed power operation runs on its controller but concerns the managed guest, which the Machine row names.
    const managedMachineName = useManagedMachineName(
      exactServerId,
      operation?.snapshot.domainRef?.kind === 'managedMachine'
        ? operation.snapshot.domainRef.id
        : null,
    );
    const [resumePending, setResumePending] = React.useState(false);
    const [resumeFeedback, setResumeFeedback] = React.useState<string | null>(
      null,
    );
    const resumeControllerRef = React.useRef<AbortController | null>(null);

    React.useEffect(() => {
      setResumePending(false);
      setResumeFeedback(null);
      return () => {
        resumeControllerRef.current?.abort();
      };
    }, [props.operationId, props.serverId]);

    const operationTitle = useActionOperationTitle(operation?.snapshot);
    React.useEffect(() => {
      props.setChrome?.({
        kind: 'card',
        title: reviewProject
          ? t('inbox.actionOperations.setupReviewTitle', { project: reviewProject })
          : operationTitle ?? t('inbox.actionOperations.unavailableTitle'),
        testID: 'action-operation-detail',
        titleTestID: 'action-operation-detail-heading',
        // The dialog preset's own height bound holds the card in the window; its body scrolls inside (FIN P4).
        scrollHost: 'bounded',
        bodyScroll: 'auto',
        dimensions: { size: 'dialog' },
        // A decision on a phone sits in thumb reach, as every approval review does.
        ...(reviewLeads ? { phonePresentation: 'sheet' as const } : {}),
      });
      return () => props.setChrome?.(null);
    }, [operationTitle, props.setChrome, reviewLeads, reviewProject]);

    const previousOperation = React.useRef(operation);
    React.useEffect(() => {
      const previous = previousOperation.current;
      previousOperation.current = operation;
      if (operation && previous && previous.serverId === operation.serverId
        && previous.snapshot.operationId === operation.snapshot.operationId
        && !isActionOperationTerminal(previous.snapshot.state)
        && isActionOperationTerminal(operation.snapshot.state)) {
        acknowledgeActionOperationPresented(operation.snapshot, operation.serverId);
      }
    }, [operation]);

    if (!operation) {
      return (
        <View style={styles.body}>
          <Text style={styles.message}>
            {t('inbox.actionOperations.unavailableDescription')}
          </Text>
          <RoundButton
            title={t('common.done')}
            onPress={props.onClose}
            testID="action-operation-done"
          />
        </View>
      );
    }

    const { snapshot, observation } = operation;
    const sourceContext = projectActionOperationSourceContext({
      isRecordingVisible,
      serverId: operation.serverId,
      snapshot,
      session,
      machineName,
      managedMachineName,
      serverProfile: operation.serverId
        ? getServerProfileById(operation.serverId)
        : null,
      audience: operation.serverId && sessionId
        ? audienceContext.presentationsBySessionKey.get(sessionAddressKey({ serverId: operation.serverId, sessionId }))
        : null,
      homeObservation: operation.serverId
        ? (homeObservations[operation.serverId] ?? null)
        : null,
    });
    const status = resolveActionOperationStatus(snapshot, observation);
    const statusLabel = describeActionOperationStatusLabel(status.label);
    const destinationSessionId =
      readActionOperationDestinationSessionId(snapshot);
    const terminal = isActionOperationTerminal(snapshot.state);
    const sudoOperation = nativeSetupOperation ?? operation;
    const sudoPrompt = readActionOperationSudoPrompt(sudoOperation.snapshot);
    const managedPrompt = readManagedInstallationPromptSnapshot(snapshot);
    const isolationUnknown = isAgentIsolationOutcomeUnknown(operation);
    // The receipt only states what happened, as one quiet line; the CHECK's row beneath is the one status
    // (checking, can't check yet, still applying, nothing left, or what to apply again).
    const isolationReceipt = isolationUnknown
      ? { quiet: true, text: t('inbox.actionOperations.isolationRecovery.receiptChecked') }
      : null;
    const failedAddress = snapshot.state === 'failed' && operation.serverId ? {
      serverId: operation.serverId, machineId: snapshot.scope.machineId, operationId: snapshot.operationId,
    } : null;
    const isMachineSetup = isMachineSetupOperationActionIdV1(snapshot.actionId);
    const investigationSubject: TriageFailureSubjectV1 | null = !failedAddress ? null
      : isDeploymentBackupEvidenceActionIdV1(snapshot.actionId) ? { kind: 'backupRun', operation: failedAddress }
      : snapshot.domainRef?.kind === 'managedMachine' || isMachineSetup
        ? { kind: 'managedMachineOperation', operation: failedAddress } : null;
    const pluginIdentity = readActionOperationPluginIdentity(snapshot.actionId);
    const detail = projectActionOperationDetail(snapshot, observation);
    const recoveryAction = failedAddress ? detail.failure?.recoveryAction : undefined;
    const recoveryDescription = translateRecovery(detail);
    const showStatusDetail =
      status.label.kind === 'producer' ||
      status.label.value === 'reconnecting' ||
      status.label.value === 'unavailable';
    const openSessionId =
      detail.nextAction?.kind === 'open_session'
        ? detail.nextAction.sessionId
        : destinationSessionId;

    const openRun = detail.nextAction?.kind === 'open_run' ? detail.nextAction : null;

    const requestHandoffResume = () => {
      if (detail.nextAction?.kind !== 'resume_handoff' || resumePending) return;
      setResumePending(true);
      setResumeFeedback(null);
      const controller = new AbortController();
      resumeControllerRef.current?.abort();
      resumeControllerRef.current = controller;
      const isCurrentRequest = () =>
        !controller.signal.aborted &&
        resumeControllerRef.current === controller;
      void resumeActionOperationHandoff({
        serverId: operation.serverId,
        handoffId: detail.nextAction.handoffId,
        sessionId: detail.nextAction.sessionId,
        targetMachineId: detail.nextAction.targetMachineId,
        signal: controller.signal,
      })
        .then((result) => {
          if (!isCurrentRequest()) return;
          setResumeFeedback(
            result.kind === 'requested'
              ? t('inbox.actionOperations.recovery.resumeRequested')
              : result.kind === 'not_available'
                ? t('inbox.actionOperations.recovery.resumeNoLongerAvailable')
                : result.message,
          );
        })
        .catch(() => {
          if (isCurrentRequest()) {
            setResumeFeedback(
              t('inbox.actionOperations.recovery.resumeFailed'),
            );
          }
        })
        .finally(() => {
          if (isCurrentRequest()) setResumePending(false);
        });
    };

    const setupReviewCard = reviewLeads && setupReviewScope ? (
      <ProjectSetupConsentReviewCard
        operation={operation}
        scope={setupReviewScope}
        decided={null}
        canApprovePermissions
        onDecided={props.onClose}
      />
    ) : null;
    const hasDetailRows = !reviewLeads || Boolean(pluginIdentity) || Boolean(sessionId) || detail.fields.length > 0;

    return (
      <View style={styles.body}>
        {reviewLeads ? setupReviewCard : <View
          accessibilityLiveRegion="polite"
          style={[
            styles.hero,
            // Red on the glyph only (FIN ruling, as the Inbox row draws it): a failure reads as glyph + ink word, no band.
            isolationReceipt?.quiet || status.tone === 'danger' ? styles.heroQuiet : undefined,
          ]}
        >
          {!terminal &&
          observation === 'available' &&
          status.label.kind === 'host' &&
          status.label.value !== 'outcome_uncertain' &&
          status.label.value !== 'needs_review' ? (
            <ActivitySpinner size="small" color={theme.colors.text.secondary} />
          ) : (
            <Icon
              name={
                snapshot.state === 'succeeded'
                  ? 'check-circle'
                  : snapshot.state === 'failed'
                    ? 'warning-circle'
                    : 'clock'
              }
              size={18}
              color={
                status.tone === 'danger'
                  ? theme.colors.status.error
                  : theme.colors.text.secondary
              }
            />
          )}
          <View style={styles.heroCopy}>
            <Text
              testID={
                isolationReceipt
                  ? 'action-operation-isolation-receipt'
                  : undefined
              }
              style={[
                styles.status,
                isolationReceipt?.quiet ? styles.statusQuiet : undefined,
              ]}
            >
              {isolationReceipt
                ? isolationReceipt.text
                : describeActionOperationStatusLabel(
                    status.label.kind === 'host' &&
                      (status.label.value === 'outcome_uncertain' ||
                        status.label.value === 'needs_review')
                      ? status.label
                      : { kind: 'host', value: snapshot.state },
                  )}
            </Text>
            {showStatusDetail ? (
              <Text style={styles.progress}>{statusLabel}</Text>
            ) : null}
            {snapshot.progress?.kind === 'determinate' ? (
              <Text style={styles.numeric}>
                {t('inbox.actionOperations.progress', {
                  current: snapshot.progress.current,
                  total: snapshot.progress.total,
                })}
              </Text>
            ) : null}
          </View>
        </View>}

        {isolationUnknown ? (
          <AgentIsolationRecovery
            operation={operation}
            check={isolationCheck}
          />
        ) : null}

        {/* Keyed by the Machine's question: a new question never inherits a draft, error or receipt. */}
        {sudoPrompt ? (
          <ActionOperationSudoQuestion key={sudoPrompt.id} operation={sudoOperation} />
        ) : null}
        {snapshot.domainRef?.kind === 'systemTask' && snapshot.domainRef.prompt ? (
          <ActionOperationSshQuestion key={snapshot.domainRef.id} operation={operation} />
        ) : null}
        {managedPrompt ? (
          <ItemGroup>
            <Item testID="action-operation-managed-question" mode="info" title={managedPrompt.message}
              titleLines={0} showChevron={false} />
          </ItemGroup>
        ) : null}

        {/* Why it failed comes first; what it ran on and its attempts read after it. */}
        {detail.failure ? (
          <ItemGroup title={t('common.error')}>
            <Item
              testID="action-operation-failure"
              mode="info"
              title={detail.failure.reason}
              titleLines={0}
            />
            {detail.failure.recoveryCommand ? (
              <SectionContentRow>
                <CodeBlockView code={detail.failure.recoveryCommand} wrap showCopyButton />
              </SectionContentRow>
            ) : null}
            {projectCommandRef?.kind === 'machineSetup' && projectCommandRef.operationId ? (
              <CountedDisclosureItem
                testID="action-operation-setup-output"
                title={t('teams.join.setupPage.seeWhatRan')}
              >
                <View style={styles.output}>
                  <ProjectCommandOutputPane operation={operation} ownerStatesExit
                    title={t('managedMachines.creation.setup')} height={280} />
                </View>
              </CountedDisclosureItem>
            ) : null}
            {detail.failure.technicalLines.length > 0 ? (
              <TechnicalDetailsDisclosure
                testID="action-operation-technical-details"
                title={t('approvals.technicalDetails')}
                lines={detail.failure.technicalLines}
              />
            ) : null}
          </ItemGroup>
        ) : null}

        {hasDetailRows ? (
          <ItemGroup title={t('inbox.actionOperations.details')}>
          {pluginIdentity ? (
            <Item
              mode="info"
              title={t('inbox.actionOperations.pluginAction')}
              subtitle={pluginIdentity}
            />
          ) : null}
          {reviewLeads ? null : (
            <Item
              mode="info"
              title={t('inbox.actionOperations.machine')}
              subtitle={joinHappierFacts(
                sourceContext.machineTitle ??
                  projectCommandRef?.machineId ??
                  snapshot.scope.machineId,
                sessionId ? null : sourceContext.contextLine,
              )}
            />
          )}
          {sessionId ? (
            <Item
              mode="info"
              title={t('inbox.actionOperations.session')}
              subtitle={joinHappierFacts(
                sourceContext.sessionTitle ?? sessionId,
                sourceContext.contextLine,
              )}
            />
          ) : null}
          {/* A held review is waiting, not running: an elapsed time would read as work in progress. */}
          {reviewLeads ? null : (
            <Item
              mode="info"
              title={
                terminal
                  ? t('inbox.actionOperations.settled')
                  : t('inbox.actionOperations.elapsed')
              }
              subtitle={formatActionOperationAge(snapshot)}
            />
          )}
          {detail.fields.map((field) => (
            <Item
              key={field.id}
              testID={`action-operation-field.${field.id}`}
              mode="info"
              title={translateDetailField(field)}
              subtitle={translateDetailFieldValue(field, detail.kind)}
            />
          ))}
          </ItemGroup>
        ) : null}

        {attempts.length > 1 ? (
          <ItemGroup title={t('inbox.actionOperations.attempts')}>
            {/* Newest first, each by its ordinal ("Attempt 3"), the way a Run names its attempts. */}
            {attempts.map((attempt, index) => (
              <Item
                key={attempt.snapshot.operationId}
                testID={`action-operation-attempt.${attempt.snapshot.operationId}`}
                mode="info"
                title={t('workflows.run.attempt', { attempt: String(attempts.length - index) })}
                subtitle={joinHappierFacts(presentFailure(attempt.snapshot)?.reason
                  ?? describeActionOperationStatusLabel({ kind: 'host', value: 'failed' }), formatActionOperationAge(attempt.snapshot))}
              />
            ))}
          </ItemGroup>
        ) : null}

        {detail.agentIsolationReview ? (
          <AgentIsolationReview
            operation={operation}
            detail={detail.agentIsolationReview}
          />
        ) : null}

        {detail.machineSetup ? <MachineSetupStepsChecklist operation={operation} attachment={detail.machineSetup} /> : null}
        {/* The open review already lists the reviewed steps, and nothing has run to show output for. */}
        {!reviewLeads && detail.projectCommand?.steps?.length ? (
          <MachineSetupStepsChecklist operation={operation} attachment={detail.projectCommand} stepOutput
            title={describeProjectCommandPurpose(detail.projectCommand.purpose)} />
        ) : null}
        {detail.machineFirewallRecovery ? <MachineFirewallRecovery recovery={detail.machineFirewallRecovery} /> : null}

        {/* Setup without attached output would only restate the status and Machine shown above. */}
        {!reviewLeads && (detail.projectCommand || detail.machineSetup?.terminalId) ? (
          <ItemGroup title={t('projects.scripts.output.title')}>
            <Item
              testID="action-operation-project-command.target"
              mode="info"
              title={t('projects.scripts.output.ranOn')}
              subtitle={
                detail.projectCommand
                  ? joinHappierFacts(
                      projectCommandMachineName ??
                        detail.projectCommand.machineId,
                      detail.projectCommand.cwd,
                    )
                  : (projectCommandMachineName ??
                    detail.machineSetup!.machineId)
              }
            />
            <View style={styles.output}>
              <ProjectCommandOutputPane
                operation={operation}
                ownerStatesExit
                title={
                  detail.projectCommand
                    ? describeProjectCommandPurpose(
                        detail.projectCommand.purpose,
                      )
                    : t('managedMachines.creation.setup')
                }
                height={280}
              />
            </View>
          </ItemGroup>
        ) : null}

        {/* Attention and recovery notices are the page's one tinted notice owner, never a local tile. */}
        {detail.warning ? (
          <AttentionBanner
            testID="action-operation-warning"
            tone="warning"
            announce="status"
            title={detail.warning.title ?? t('inbox.actionOperations.warning.cleanupTitle')}
            description={detail.warning.description ?? t('inbox.actionOperations.warning.cleanupDescription')}
            details={detail.warning.description ? undefined : [detail.warning.message]}
          />
        ) : null}

        {operation.followUpAttention ? (
          <AttentionBanner
            testID="action-operation-follow-up-attention"
            tone="warning"
            announce="status"
            title={operation.followUpAttention}
          />
        ) : null}

        {recoveryDescription ? (
          <AttentionBanner
            testID="action-operation-recovery"
            tone="neutral"
            announce="status"
            iconName="info"
            title={t('inbox.actionOperations.recovery.title')}
            description={recoveryDescription}
          />
        ) : null}

        {resumeFeedback ? (
          <Text
            testID="action-operation-resume-feedback"
            accessibilityLiveRegion="polite"
            role="status"
            style={styles.cancelFeedback}
          >
            {resumeFeedback}
          </Text>
        ) : null}

        {detail.resultSummary.length > 0 || detail.resultTechnicalLines.length > 0 ? (
          <ItemGroup title={t('inbox.actionOperations.resultSummary')}>
            {detail.resultSummary.map((row) => (
              <Item
                key={row.label}
                testID={`action-operation-result.${row.label}`}
                mode="info"
                title={row.label}
                subtitle={row.value}
                subtitleLines={0}
              />
            ))}
            {detail.resultTechnicalLines.length > 0 ? (
              <TechnicalDetailsDisclosure
                testID="action-operation-result-technical-details"
                title={t('approvals.technicalDetails')}
                lines={detail.resultTechnicalLines}
              />
            ) : null}
          </ItemGroup>
        ) : null}

        {investigationSubject && operation.serverId ? <SectionContentRow>
          {/* Setup evidence is on the guest. Its Agent actions use the Account's receiver. */}
          <FailureInvestigationActions subject={investigationSubject} serverId={operation.serverId}
            controllerMachineId={isMachineSetup ? undefined : snapshot.scope.machineId}
            compact={false} emphasis={recoveryAction?.kind === 'setup_retry' ? 'secondary' : undefined}
            testID="action-operation-investigate" />
        </SectionContentRow> : null}

        {/* The review's own Run setup and Deny are this dialog's actions; Collapse would only repeat its close. */}
        {reviewLeads ? null : <ActionOperationDetailControls
          operation={operation}
          terminal={terminal}
          canCancel={Boolean(operation.serverId) && detail.canCancel && !setupReviewScope}
          onClose={props.onClose}
          leading={
            <>
              {starterReceipt ? (
                <RoundButton
                  title={t('common.continue')}
                  testID="action-operation-continue-starter"
                  onPress={() => {
                    if (!operationBinding?.isCurrent()) return;
                    openNewApp(null, { serverId: starterReceipt.scope.serverId, machineId: snapshot.scope.machineId }, { starterReceipt });
                    props.onClose();
                  }}
                />
              ) : null}
              {recoveryAction && failedAddress ? (
                <ActionOperationRecoveryButton recovery={recoveryAction} serverId={failedAddress.serverId} onOpened={props.onClose} />
              ) : null}
              {detail.nextAction?.kind === 'open_deployment_backups' ? (
                <OpenDeploymentBackupsButton
                  serverId={detail.nextAction.serverId}
                  environmentId={detail.nextAction.environmentId}
                  onOpened={props.onClose}
                />
              ) : null}
              {operation.serverId &&
              detail.nextAction?.kind === 'resume_handoff' ? (
                <RoundButton
                  title={t('inbox.actionOperations.recovery.resumeAction')}
                  testID="action-operation-resume-handoff"
                  loading={resumePending}
                  disabled={
                    resumePending ||
                    resumeFeedback ===
                      t('inbox.actionOperations.recovery.resumeRequested')
                  }
                  onPress={requestHandoffResume}
                />
              ) : null}
              {openRun && operation.serverId ? (
                <RoundButton
                  title={t('runs.openRun')}
                  testID="action-operation-open-run"
                  onPress={() => {
                    props.onClose();
                    void openRunDetails({ serverId: operation.serverId, machineId: snapshot.scope.machineId,
                      runId: openRun.runId, sessionId: openRun.sessionId });
                  }}
                />
              ) : null}
              {openSessionId &&
              readActionOperationDestinationServerId(
                snapshot,
                operation.serverId,
              ) ? (
                <RoundButton
                  title={t('runs.openSession')}
                  testID="action-operation-open-session"
                  onPress={() => {
                    router.push(
                      createActivitySurfaceSessionRoute(
                        openSessionId,
                        readActionOperationDestinationServerId(
                          snapshot,
                          operation.serverId,
                        ),
                      ),
                    );
                    props.onClose();
                  }}
                />
              ) : null}
            </>
          }
        />}
      </View>
    );
  },
);

const styles = StyleSheet.create((theme) => ({
  body: {
    paddingHorizontal: theme.space.s20,
    paddingTop: theme.space.s12,
    paddingBottom: theme.space.s20,
    gap: theme.space.s12,
  },
  hero: {
    borderRadius: 14,
    paddingHorizontal: theme.space.s16,
    paddingVertical: theme.space.s12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space.s12,
    backgroundColor: theme.colors.surface.elevated,
  },
  heroQuiet: {
    backgroundColor: 'transparent',
    paddingVertical: 0,
  },
  heroCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  status: {
    color: theme.colors.text.primary,
    fontWeight: '700',
  },
  statusQuiet: {
    color: theme.colors.text.secondary,
    fontWeight: '400',
  },
  progress: {
    color: theme.colors.text.secondary,
  },
  numeric: {
    color: theme.colors.text.secondary,
    fontVariant: ['tabular-nums'],
  },
  message: {
    color: theme.colors.text.secondary,
  },
  output: {
    paddingHorizontal: theme.space.s12,
    paddingBottom: theme.space.s12,
  },
  cancelFeedback: {
    color: theme.colors.text.primary,
  },
}));
