import * as React from 'react';
import { ACCOUNT_DELETE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/accountLifecycleActionIdsV1';
import { AccountErasureReviewV1Schema } from '@happier-dev/protocol/auth/accountErasureReview';
import { requestOpenExternalUrl } from '@/utils/url/requestOpenExternalUrl';
import { DeploymentRailpackReviewFacts } from '@/components/projects/deployments/DeploymentRailpackReviewFacts';
import type { ApprovalRequest } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { MachineDeploymentReferencesResultV1Schema } from '@happier-dev/protocol/machines/machineReferenceCensusV1';
import { MachineServicesListResultV1Schema } from '@happier-dev/protocol/actions/specs/machine/services';
import { BOT_TEMPLATE_INSTANTIATE_ACTION_ID_V1 } from '@happier-dev/protocol/bots/templates/botTemplateActionIdsV1';
import { PLUGIN_SESSION_HOOK_INSTALL_ACTION_ID_V1, PROJECT_SOURCE_MOVE_TO_TEAM_ACTION_ID_V1, WORKFLOW_RUN_START_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { PluginSessionHookInstallPreparedInputV1Schema } from '@happier-dev/protocol/sessions/external/hookManagementV1';
import { formatSessionHookInstallPreview } from '@/components/settings/externalSessions/formatSessionHookInstallPreview';
import { WorkflowRepositoryRunReviewV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { BotTemplateReleaseV1Schema } from '@happier-dev/protocol/bots/templates/botTemplateV1';
import { BotTemplatePreview } from '@/components/sessions/bots/templates/BotTemplatePreview';
import { readNonEmptyString, readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { HandoffTargetReplacementApprovalV1Schema, type HandoffTargetReplacementApprovalV1 } from '@happier-dev/protocol/sessions/control/handoff/handoffTargetReplacementApprovalV1';
import { DeploymentEnvironmentCreationReviewV1Schema, type DeploymentEnvironmentCreationReviewV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentNewProjectV1Schema } from '@happier-dev/protocol/deployments/storedAppInputV1';
import { DeploymentTemplateInstantiationReviewV1Schema, type DeploymentTemplateInstantiationReviewV1 } from '@happier-dev/protocol/deployments/deploymentTemplateInstantiationV1';
import { DeploymentDomainNativeSetupReviewV1Schema, type DeploymentDomainNativeSetupReviewV1 } from '@happier-dev/protocol/deployments/deploymentDomainV1';
import {
  DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1,
  DEPLOYMENT_DEPLOY_ACTION_ID_V1,
  DEPLOYMENT_DOMAIN_ADD_ACTION_ID_V1,
  DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1,
} from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { readDeploymentRefusalRecoveryV1 } from '@happier-dev/protocol/deployments/deploymentFailureRecoveryV1';

import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { ArtifactEditProposalReview } from '@/components/artifacts/ArtifactEditProposal';
import { renderDeploymentCreationDefaultsRows } from '@/components/projects/deployments/DeploymentCreationDefaultsRows';
import { useDeploymentAccountController } from '@/components/projects/deployments/useDeploymentProject';
import { useDeploymentEnvironmentTitles } from '@/components/projects/deployments/useDeploymentReads';
import { MACHINE_DEPLOYMENT_ROLES, machineServiceDisplayName } from '@/components/machines/services/machineServicesPresentation';
import { deployersLabel } from '@/components/projects/deployments/DeploymentDeployerFields';
import { deploymentBackupCredentialLabel } from '@/components/projects/deployments/deploymentPresentation';
import { PluginMark } from '@/components/settings/plugins/PluginMark';
import { Icon } from '@/components/ui/icons/Icon';
import { SetupSteps, type SetupStep } from '@/components/ui/setupBlocks/SetupSteps';
import { RowStatusLine } from '@/components/ui/status/RowStatusLine';
import { AttentionBanner } from '@/components/ui/lists/AttentionBanner';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { SectionContentRow } from '@/components/ui/lists/SectionContentRow';
import { useLayoutPresentationActive } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { CodeBlockView } from '@/components/ui/code/blocks/CodeBlockView';
import { DiffViewer } from '@/components/ui/code/diff/DiffViewer';
import { useServerScopedMachineLabel, useSessionSelector } from '@/sync/store/hooks';
import { SESSION_HANDOFF_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { readDisplayMachineIdForSession } from '@/sync/ops/sessionMachineTarget';
import { useServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { useTeamsDirectoryRow } from '@/hooks/teams/useTeamsDirectoryRow';
import { joinList } from '@/utils/text/joinList';
import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { machinePageHref } from '@/components/machines/page/machinePageHref';
import { useMachinesDoor } from '@/components/machines/page/machinesDoor';
import { DeploymentAddPortsFacts } from './DeploymentAddPortsFacts';
import { useServerScopedMachine } from '@/sync/domains/state/storage';
import { t } from '@/text';
import { usePreferredLanguage } from '@/text/usePreferredLanguage';

import { ActionApprovalFieldsCard } from './ActionApprovalFieldsCard';
import { ApprovalIncludedSteps } from './ApprovalIncludedSteps';
import { ApprovalPreviewFacts, ApprovalPreviewSummary } from './ApprovalPreviewCard';
import { ApprovalVisualPreview } from './ApprovalVisualPreview';
const LazyPetImportConfirmationCard = React.lazy(() =>
  import('./PetImportConfirmationCard').then((module) => ({
    default: module.PetImportConfirmationCard,
  })),
);
import { readPetImportConfirmationV1 } from '@happier-dev/protocol/pets/importActionV1';
import { ComputerActionApprovalCard, describeComputerActionApproval, type ComputerActionApproval } from './ComputerActionApprovalCard';
import { ComputerApprovalCapture } from './ComputerApprovalCapture';
import { describeDeploymentFolderReviewFiles, NamedMachines, readDeploymentReviewMachineIds } from './DeploymentReviewApprovalFacts';
import { DeploymentRequestFacts, readDeploymentRequest } from './DeploymentRequestFacts';
import { ProjectCommandApprovalFacts, readProjectCommandApproval } from './ProjectCommandApprovalFacts';
import { ReviewApplyCoverageFact } from './ReviewApplyCoverageFact';
import { describeApprovalRequestFields, resolveApprovalVisualPreview } from './approvalFieldValues';
import { FieldValue } from '@/components/ui/lists/FieldRow';
import { readApprovalPreviewSummary } from './actionApprovalPresentation';
import { readApprovalDocEditProposal } from './actionApprovalReview';
import { HandoffTargetConsequencesCard, describeHandoffTargetApproval } from './HandoffTargetConsequencesCard';
import { formatPathRelativeToHome } from '@/utils/sessions/sessionUtils';
import type { Machine } from '@/sync/domains/state/storageTypes';

const selectHandoffMachineHomeDir = (machine: Machine | null): string | undefined => machine?.metadata?.homeDir ?? undefined;
import { readResourceProposalApproval } from './resourceProposal/readResourceProposalApproval';
import { ResourceProposalOperandFacts } from './resourceProposal/ResourceProposalBody';
import { readResourceProposalTitle } from './resourceProposal/resourceProposalLabels';

export type ApprovalReviewFactsInput = Readonly<{
  actionId: ApprovalRequest['actionId'];
  actionArgs: unknown;
  preview: unknown;
  authoredCompose?: string;
  status?: ApprovalRequest['status'];
  execution?: ApprovalRequest['execution'];
  serverId: string | null;
  testID: string;
}>;

/**
 * The facts of an admitted review, independent of an Artifact and of its answer lifecycle. Retained reviews
 * supply their existing choice controllers; immediate and in-step hosts carry the same frozen review facts.
 */
export function ApprovalReviewFacts(props: ApprovalReviewFactsInput & Readonly<{
  fields?: React.ComponentProps<typeof ActionApprovalFieldsCard> | null;
  presetSubject?: React.ComponentProps<typeof ActionApprovalFieldsCard>['presetSubject'];
  computer?: ComputerActionApproval | null;
  onChooseComputerTarget?: () => void;
  handoffTarget?: React.ReactNode;
  resourceProposal?: React.ReactNode;
  decided?: boolean;
  /** The host may place the consequence sentence in its own header or Request section. */
  summaryPlacement?: 'body' | 'host';
  /** Retained visual surfaces keep the Artifact identity their existing presenter uses. */
  artifactId?: string;
  /** The person's own confirmation (`diagnostics`) keeps Technical details only for what they can act on. */
  technical?: React.ComponentProps<typeof ActionApprovalFieldsCard>['technical'];
}>) {
  const { actionId, actionArgs, preview, serverId, testID } = props;
  const botRelease = React.useMemo(() => {
    if (actionId !== BOT_TEMPLATE_INSTANTIATE_ACTION_ID_V1) return null;
    const parsed = BotTemplateReleaseV1Schema.safeParse(readRecord(readRecord(preview).hostReviewedContent).release);
    return parsed.success ? parsed.data : null;
  }, [actionId, preview]);
  const repositoryReview = React.useMemo(() => {
    if (actionId !== WORKFLOW_RUN_START_ACTION_ID_V1) return null;
    const carried = readRecord(readRecord(readRecord(preview).hostReviewedContent).repositoryWorkflowReview);
    const parsed = WorkflowRepositoryRunReviewV1Schema.safeParse({ files: carried.files });
    return parsed.success ? parsed.data : null;
  }, [actionId, preview]);
  const request = React.useMemo(() => ({ actionId, actionArgs, preview, status: props.status, execution: props.execution }),
    [actionId, actionArgs, preview, props.status, props.execution]);
  const sessionHookInstallReview = React.useMemo(() => actionId === PLUGIN_SESSION_HOOK_INSTALL_ACTION_ID_V1
    ? PluginSessionHookInstallPreparedInputV1Schema.safeParse(actionArgs).data?.installPreview
    : undefined, [actionId, actionArgs]);
  const deploymentRequest = React.useMemo(() => readDeploymentRequest(request), [request]);
  const deployment = deploymentRequest?.kind === 'review' ? deploymentRequest.approval : null;
  const template = React.useMemo(() => readDeploymentTemplateApprovalReview(preview), [preview]);
  const domainSetup = React.useMemo((): DeploymentDomainNativeSetupReviewV1['domainNativeSetup'] | null => {
    if (actionId !== DEPLOYMENT_DOMAIN_ADD_ACTION_ID_V1) return null;
    if (props.execution?.ok === false && props.execution.errorCode) {
      const recovery = readDeploymentRefusalRecoveryV1(props.execution.errorCode, props.execution.details)?.nextAction;
      if (recovery?.destination === 'machineAdminAccess' && recovery.machineId) {
        return [{ machineId: recovery.machineId, status: 'accessRequired' }];
      }
    }
    const parsed = DeploymentDomainNativeSetupReviewV1Schema.safeParse(readRecord(preview).hostReviewedContent);
    return parsed.success ? parsed.data.domainNativeSetup : null;
  }, [actionId, preview, props.execution]);
  const creation = React.useMemo(() => {
    const parsed = DeploymentEnvironmentCreationReviewV1Schema.safeParse(readRecord(preview).deploymentReview);
    return parsed.success ? parsed.data : null;
  }, [preview]);
  const newProject = creation && actionId === DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1
    ? DeploymentNewProjectV1Schema.safeParse(readRecord(actionArgs).newProject)
    : null;
  const command = React.useMemo(() => deployment || template ? null : readProjectCommandApproval(request), [deployment, request, template]);
  const computer = React.useMemo(() => props.computer === undefined ? describeComputerActionApproval(request) : props.computer, [props.computer, request]);
  const edit = React.useMemo(() => readApprovalDocEditProposal(request), [request]);
  const visual = React.useMemo(() => resolveApprovalVisualPreview(request), [request]);
  const resource = React.useMemo(() => readResourceProposalApproval(request), [request]);
  // Hatch pet's import request: its preview card is the confirmation (Add to my pets is approving it).
  const petImport = React.useMemo(() => readPetImportConfirmationV1(request), [request]);
  const handoff = React.useMemo(() => HandoffTargetReplacementApprovalV1Schema.safeParse(readRecord(preview).handoffTargetReplacementApproval), [preview]);
  const sourceMove = readRecord(readRecord(preview).moveToTeam);
  const hasSourceMove = actionId === PROJECT_SOURCE_MOVE_TO_TEAM_ACTION_ID_V1 && typeof sourceMove.teamId === 'string';
  const generic = !hasSourceMove && !deploymentRequest && !template && !command && !computer && !edit && !resource && !props.resourceProposal && !petImport;
  const language = usePreferredLanguage();
  const fields = React.useMemo(() => generic && props.fields === undefined ? describeApprovalRequestFields(request) : null, [generic, language, props.fields, request]);
  const reboot = readRecord(readRecord(preview).machineRebootReview);
  const accountErasure = React.useMemo(() => (actionId === ACCOUNT_DELETE_ACTION_ID_V1
    ? AccountErasureReviewV1Schema.safeParse(readRecord(preview).accountErasure) : null), [actionId, preview]);
  const hasPreviewSummary = React.useMemo(
    () => props.summaryPlacement !== 'host' && !deploymentRequest && !template && !computer
      && Boolean(readApprovalPreviewSummary(preview, request)),
    [computer, deploymentRequest, preview, props.summaryPlacement, request, template],
  );
  const storeCancellations = accountErasure?.success ? accountErasure.data.storeCancellations : undefined;
  return <>
    {botRelease ? <BotTemplatePreview content={botRelease.content} /> : null}
    {hasSourceMove ? <ProjectSourceMoveFacts review={sourceMove} serverId={serverId} /> : null}
    {repositoryReview ? <ItemGroup title={t('workflows.destination.repository.title')}>
      {repositoryReview.files.map(file => <React.Fragment key={file.workflow}>
        <Item title={file.path} subtitle={t(`workflows.destination.repository.${file.consent}`)} />
        <SectionContentRow continuesRow>
          <CodeBlockView code={file.yaml} language="yaml" wrap showCopyButton />
        </SectionContentRow>
      </React.Fragment>)}
    </ItemGroup> : null}
    <ApprovalPreviewFacts request={request} preview={preview} serverId={serverId} />
    {storeCancellations?.length ? <AttentionBanner testID={`${testID}.store-cancellation-warning`}
      title={t('settingsAccount.storeCancellationBillingContinues')} /> : null}
    {storeCancellations?.length ? <ItemGroup>{storeCancellations.map(cancellation => <Item
      key={cancellation.store}
      testID={`${testID}.store-cancellation.${cancellation.store}`}
      title={t('settingsAccount.storeCancellationLink', { store: cancellation.store })}
      onPress={() => { void requestOpenExternalUrl(cancellation.url, { serverId: serverId ?? undefined }); }}
    />)}</ItemGroup> : null}
    {sessionHookInstallReview ? <ItemGroup><SectionContentRow testID={`${testID}.session-hook-install`}>
      <CodeBlockView code={formatSessionHookInstallPreview(sessionHookInstallReview)} wrap />
    </SectionContentRow></ItemGroup> : null}
    {hasPreviewSummary ? (
      <ItemGroup><SectionContentRow testID={`${testID}.preview`}>
        <ApprovalPreviewSummary preview={preview} request={request} serverId={serverId} />
      </SectionContentRow></ItemGroup>
    ) : null}
    {/* A Fix approved away from the Review card (Inbox, phone) still says which reviewers its findings come from (R12 M13). */}
    {actionId === 'review.apply' ? <ReviewApplyCoverageFact actionArgs={actionArgs} serverId={serverId} testID={`${testID}.review-coverage`} /> : null}
    {petImport ? <ItemGroup><SectionContentRow testID={`${testID}.pet-import`}>
      <React.Suspense fallback={null}>
        <LazyPetImportConfirmationCard confirmation={petImport} serverId={serverId} testID={`${testID}.pet-import.card`} />
      </React.Suspense>
    </SectionContentRow></ItemGroup> : null}
    {visual ? <ApprovalVisualPreview preview={visual} artifactId={props.artifactId ?? testID} serverId={serverId} testID={`${testID}.visual`} /> : null}
    {deploymentRequest ? <DeploymentRequestFacts reading={deploymentRequest} request={request} serverId={serverId}
      technical={props.technical} testID={testID} decided={props.decided} /> : null}
    {domainSetup?.length ? <ItemGroup title={t('projects.deployments.review.domainSetupTitle')}>
      {domainSetup.map(machine => <DomainSetupMachineRow key={machine.machineId} machine={machine}
        serverId={serverId} testID={`${testID}.domain-setup.${machine.machineId}`} />)}
    </ItemGroup> : null}
    {template ? <DeploymentTemplateFacts review={template} serverId={serverId ?? null} testID={`${testID}.template`} /> : null}
    {creation ? <DeploymentCreationReviewFacts review={creation} authoredCompose={props.authoredCompose}
      newProjectName={newProject?.data?.name} serverId={serverId} testID={`${testID}.creation-review`} />
      : props.authoredCompose && (actionId === DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1 || actionId === DEPLOYMENT_DEPLOY_ACTION_ID_V1)
        ? <DeploymentAddPortsFacts document={props.authoredCompose} serverId={serverId}
          machineId={(deployment ? readDeploymentReviewMachineIds(deployment.review)[0] : null) ?? readDeploymentCreateMachineId(actionArgs, serverId)}
          testID={`${testID}.ports`} />
        : null}
    {computer ? <ItemGroup title={t('computerUse.approval.sectionTitle')}><SectionContentRow>
      <ComputerActionApprovalCard presentation={computer} titled serverId={serverId} onChooseTarget={props.onChooseComputerTarget}
        media={<ComputerApprovalCapture presentation={computer} serverId={serverId} testID={`${testID}.computer-action-crop`} />} />
    </SectionContentRow></ItemGroup> : null}
    {props.handoffTarget ?? (handoff.success ? <PreparedHandoffTargetFacts approval={handoff.data} actionArgs={actionArgs}
      sourceSessionId={actionId === SESSION_HANDOFF_ACTION_ID_V1 ? readNonEmptyString(readRecord(actionArgs).sessionId) ?? null : null}
      serverId={serverId} /> : null)}
    {props.resourceProposal ? props.resourceProposal : resource ? <ItemGroup title={readResourceProposalTitle(resource)} clipContent>
      <ResourceProposalOperandFacts model={resource} testID={`${testID}.resource-proposal`} />
    </ItemGroup> : command ?
      <ProjectCommandApprovalFacts presentation={command} anatomy="page" technical={props.technical} testID={`${testID}.project-command`} />
    : edit ? <ItemGroup title={t('approvals.details')}><SectionContentRow>
      <ArtifactEditProposalReview proposal={edit} testID={`${testID}.doc-edit-proposal`} />
    </SectionContentRow></ItemGroup> : generic ? props.fields === undefined && fields
      ? <ActionApprovalFieldsCard presentation={fields} request={request} anatomy="page" serverId={serverId} presetSubject={props.presetSubject}
        technical={props.technical} />
      : props.fields ? <ActionApprovalFieldsCard {...props.fields} /> : null : null}
    {reboot.kind === 'machineReboot' ? <PreparedMachineRebootFacts review={reboot} serverId={serverId} testID={`${testID}.reboot`} /> : null}
    {/* A previews switch's and a backup setup's own facts say what they do; their steps are mechanism, one press away. */}
    {!hasSourceMove ? <ApprovalIncludedSteps preview={preview} serverId={serverId} testID={`${testID}.included-steps`}
      placement={deploymentRequest?.kind === 'environmentUpdate' && deploymentRequest.approval.previewTemplate !== undefined || actionId === DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1 ? 'technical' : 'section'} /> : null}
  </>;
}

function ProjectSourceMoveFacts({ review, serverId }: Readonly<{
  review: Readonly<Record<string, unknown>>;
  serverId: string | null;
}>) {
  const { binding } = useServerCredentialAccountScopeBinding(serverId);
  const team = useTeamsDirectoryRow(binding?.scope, readNonEmptyString(review.teamId) ?? '')?.name ?? t('common.unknown');
  const source = readNonEmptyString(readRecord(review.source).name) ?? t('common.unknown');
  const machines = Array.isArray(review.machines) ? review.machines.map(readRecord) : [];
  const machineIds = machines.map(machine => readNonEmptyString(machine.machineId)).filter(id => id !== undefined);
  const environments = Array.isArray(review.environments)
    ? review.environments.map(environment => readNonEmptyString(readRecord(environment).name)).filter(name => name !== undefined)
    : [];
  const documentCount = Array.isArray(review.artifactIds) ? review.artifactIds.length : 0;
  const removesDirectMachineAccess = readRecord(review.withdrawal).removableMachineIds;
  const related = [
    Array.isArray(review.usedSecrets) && review.usedSecrets.length ? t('projects.sources.moveReview.secrets') : null,
    Array.isArray(review.ciTokens) && review.ciTokens.length ? t('projects.sources.moveReview.tokens') : null,
    Array.isArray(review.triggers) && review.triggers.length ? t('projects.sources.moveReview.triggers') : null,
  ].filter(value => value !== null);
  return <ItemGroup>
    {machineIds.length ? <NamedMachines ids={machineIds} serverId={serverId}>{names =>
      <Item mode="info" title={t('projects.sources.moveReview.computers', { team })}
        subtitle={joinList(machineIds.map(id => names[id] ?? t('approvals.machineNotKnown')))} />
    }</NamedMachines> : null}
    {machines.some(machine => machine.encrypted === true) ? <Item mode="info" title={t('projects.sources.moveReview.encryptedComputers')} /> : null}
    <Item mode="info" title={t('projects.sources.moveReview.app', { source, team })}
      subtitle={[joinList(environments), t('projects.sources.moveReview.documents', { count: documentCount })].filter(Boolean).join(' · ')} />
    {related.map(title => <Item key={title} mode="info" title={title} />)}
    <Item mode="info" title={t('projects.sources.moveReview.yourAccess')}
      subtitle={[t('projects.sources.moveReview.throughTeam'), Array.isArray(removesDirectMachineAccess) && removesDirectMachineAccess.length
        ? t('projects.sources.moveReview.directComputerAccess') : null].filter(Boolean).join(' ')} />
  </ItemGroup>;
}

function readDeploymentCreateMachineId(actionArgs: unknown, serverId: string | null): string | null {
  const args = readRecord(actionArgs);
  if (typeof args.serverId === 'string' && args.serverId.length > 0 && serverId
    && !areServerProfileIdentifiersEquivalent(args.serverId, serverId)) {
    return null;
  }
  const firstLink = readRecord(args.firstTargetLink);
  const machines = Array.isArray(firstLink.machines) ? firstLink.machines : [];
  const first = readRecord(machines[0]);
  if (typeof first.machineId === 'string' && first.machineId.length > 0) {
    return first.machineId;
  }
  return typeof args.controllerMachineId === 'string' && args.controllerMachineId.length > 0
    ? args.controllerMachineId
    : null;
}

function DomainSetupMachineRow({ machine, serverId, testID }: Readonly<{
  machine: DeploymentDomainNativeSetupReviewV1['domainNativeSetup'][number];
  serverId: string | null;
  testID: string;
}>) {
  const router = useRouter();
  const door = useMachinesDoor();
  const name = useServerScopedMachineLabel(serverId, machine.machineId) ?? machine.machineId;
  const blocked = machine.status === 'accessRequired';
  return <Item testID={testID} title={name} subtitle={t(`projects.deployments.review.domainSetup.${machine.status}`)}
    detail={blocked ? t('machineDetailPage.security.admin.title') : undefined}
    onPress={blocked ? () => router.push(machinePageHref({ door,
      target: { machineId: machine.machineId, ...(serverId ? { serverId } : {}) }, tab: { id: 'security', reveal: 'admin' },
    })) : undefined} />;
}

function selectHandoffSourceMachineId(session: Parameters<typeof readSessionOwnerMetadataView>[0] | null): string | null {
  return session ? readDisplayMachineIdForSession({ metadata: readSessionOwnerMetadataView(session) }) || null : null;
}

function PreparedHandoffTargetFacts(props: Readonly<{ approval: HandoffTargetReplacementApprovalV1; actionArgs: unknown;
  sourceSessionId: string | null; serverId: string | null }>) {
  const targetServerId = props.serverId ?? props.approval.serverId;
  const sourceMachineId = useSessionSelector(props.sourceSessionId ?? '', targetServerId, selectHandoffSourceMachineId);
  const sourceMachineName = useServerScopedMachineLabel(targetServerId, sourceMachineId);
  const machineName = useServerScopedMachineLabel(targetServerId, props.approval.machineId);
  const machineHomeDir = useServerScopedMachine(targetServerId, props.approval.machineId, selectHandoffMachineHomeDir);
  const presentation = describeHandoffTargetApproval({
    approval: props.approval, actionArgs: props.actionArgs,
    source: { machineLabel: sourceMachineName ?? sourceMachineId, pathLabel: null },
    destination: {
      machineLabel: machineName ?? props.approval.machineId,
      pathLabel: formatPathRelativeToHome(props.approval.canonicalRoot, machineHomeDir),
    },
  });
  return <ItemGroup title={t('sessionHandoff.targetApproval.title')}><SectionContentRow>
    <HandoffTargetConsequencesCard presentation={presentation} />
  </SectionContentRow></ItemGroup>;
}

/** The installed template owner's review, carried in the same approval preview as a deploy review. */
function readDeploymentTemplateApprovalReview(preview: unknown): DeploymentTemplateInstantiationReviewV1 | null {
  const parsed = DeploymentTemplateInstantiationReviewV1Schema.safeParse(readRecord(preview).deploymentReview);
  return parsed.success ? parsed.data : null;
}

/**
 * What a stepped draft asked to create, read from the exact operands its prepared review was made from (any edit
 * drops the prepared review, so these stay the reviewed facts). Carried approval reviews have no draft and omit it.
 */
export type DeploymentCreationReviewPlan = Readonly<{
  newProjectName: string | null;
  environment: Readonly<{ name: string; production: boolean; deployers: Parameters<typeof deployersLabel>[0] }>;
  runs: Readonly<{ kind: 'repository'; ref: string } | { kind: 'compose' } | { kind: 'image'; image: string } | { kind: 'app'; name: string }
    | { kind: 'folder'; folder: string }> | null;
  /** `machineId` is the Machine the runs row names, so the defaults rows don't name it again. */
  runsOn: Readonly<{ kind: 'machine'; machine: string; machineId: string }
    | { kind: 'platform'; platform: string; pluginId: string; machine: string; machineId: string; resource: 'create' | 'existing'; resourceName: string | null }>;
  /** Create has answered (a refusal or an approval request): what was asked stays, what would follow goes. */
  answered: boolean;
  /** Create refused: nothing was created, and the Environment row says it couldn't be (journey-deploy revFail). */
  refused: boolean;
  /**
   * Create saved the Environment, then the platform refused its resource (journey-deploy revFail after a partial
   * Create): the Environment row says it is saved and the platform row carries the platform's refusal.
   */
  platformRefused?: Readonly<{ status: string }>;
}>;

/** The order things happen after Create, from what the prepared review creates (journey-deploy rev "What happens next"). */
export function deploymentCreationNextSteps(plan: DeploymentCreationReviewPlan): readonly SetupStep[] {
  const { runsOn } = plan;
  return [
    { key: 'create', title: plan.newProjectName ? t('newApp.deploy.plan.stepCreateProject', { name: plan.newProjectName })
      : t('newApp.deploy.plan.stepCreate'), detail: t('newApp.deploy.plan.stepCreateNote') },
    ...(runsOn.kind === 'platform' ? [{ key: 'link', title: runsOn.resource === 'create'
      ? t('newApp.deploy.plan.stepPlatformCreate', { platform: runsOn.platform })
      : t('newApp.deploy.plan.stepPlatformLink', { platform: runsOn.platform }) }] : []),
    { key: 'deploy', title: t('newApp.deploy.plan.stepDeploy'), detail: t('newApp.deploy.plan.stepDeployNote') },
  ];
}

/**
 * Both prepared drafts and carried reviews show the resolver's exact frozen defaults. A stepped draft also passes
 * its plan, and the defaults then read as the review's groups: what Happier creates, how it deploys, what happens next.
 */
export function DeploymentCreationReviewFacts(props: Readonly<{
  review: DeploymentEnvironmentCreationReviewV1;
  serverId: string | null;
  testID: string;
  plan?: DeploymentCreationReviewPlan;
  newProjectName?: string;
  authoredCompose?: string;
  /** A draft's cost facts (the chosen platform's declared plans), their own group before what happens next. */
  cost?: React.ReactNode;
}>) {
  const { review, testID, plan } = props;
  const newProjectName = plan?.newProjectName ?? props.newProjectName;
  const builder = useServerScopedMachineLabel(props.serverId, review.creationDefaults.values.buildMachineId ?? null);
  const controller = useServerScopedMachineLabel(props.serverId, review.creationDefaults.values.controllerMachineId ?? null);
  const machineName = (id: string) => (id === review.creationDefaults.values.buildMachineId ? builder : controller) ?? t('approvals.machineNotKnown');
  const defaultsRows = renderDeploymentCreationDefaultsRows({ defaults: review.creationDefaults, machineName, testID: `${testID}.defaults`,
    namedMachineId: plan?.runs ? plan.runsOn.machineId : null, copied: review.copy !== undefined });
  const runsOn = plan?.runsOn;
  // How many versions are kept is said once, by its defaults row (PAGE-ACCEPT-176 R13-D8).
  const copyIncluded = (review.copy?.included ?? []).filter(value => !(value.startsWith('retainPreviousDeployments:copy')
    && review.creationDefaults.values.retainPreviousDeployments !== undefined));
  // What is left out reads as the same names the Deploy review lists, collapsed past a handful by the shared value.
  const folderRows = review.folder ? describeDeploymentFolderReviewFiles(review.folder).map((row) => 'names' in row
    ? <Item key={row.key} testID={`${testID}.${row.key}`} title={row.label} accessoryLayout="stacked" showChevron={false}
        rightElement={<FieldValue value={row.value} names={row.names} />} />
    : <Item key={row.key} testID={`${testID}.${row.key}`} mode="info" title={row.label} subtitle={row.value} />) : null;
  return <>
    {plan || newProjectName ? <ItemGroup testID={`${testID}.creates`} title={t('newApp.deploy.plan.createsTitle')}>
      {newProjectName ? <Item testID={`${testID}.creates.project`} mode="info" icon={<Icon name="folder" />}
        title={t('newApp.deploy.plan.project', { name: newProjectName })}
        subtitle={plan?.answered ? t('newApp.deploy.plan.notCreated') : t('newApp.deploy.plan.projectNote')} /> : null}
      {plan ? <Item testID={`${testID}.creates.environment`} mode="info" icon={<Icon name="rocket" />}
        title={t('newApp.deploy.plan.environment', { name: plan.environment.name })}
        subtitle={plan.refused ? <RowStatusLine testID={`${testID}.creates.environment.refused`} tone="bad"
          text={t('newApp.deploy.plan.refusedRow')} />
          : plan.platformRefused ? t('newApp.deploy.plan.saved')
          : plan.answered ? t('newApp.deploy.plan.notCreated')
          : [plan.environment.production ? t('newApp.deploy.plan.production') : null,
            t('newApp.deploy.plan.deployers', { who: deployersLabel(plan.environment.deployers) })].filter(Boolean).join(' · ')} /> : null}
      {plan && runsOn?.kind === 'platform' ? <Item testID={`${testID}.creates.platform`} mode="info"
        icon={<PluginMark title={runsOn.platform} pluginId={runsOn.pluginId} />}
        title={runsOn.resource === 'create' ? t('newApp.deploy.plan.platformCreate', { platform: runsOn.platform })
          : t('newApp.deploy.plan.platformLink', { platform: runsOn.platform })}
        subtitle={plan.platformRefused ? <RowStatusLine testID={`${testID}.creates.platform.refused`} tone="bad"
          text={plan.platformRefused.status} />
          : plan.answered ? t('newApp.deploy.plan.notCreated')
          : runsOn.resource === 'create' ? t('newApp.deploy.plan.platformCreateNote', { platform: runsOn.platform })
          : t('newApp.deploy.plan.platformLinkNote')} /> : null}
    </ItemGroup> : null}
    {plan?.answered ? null : <>
      {plan && runsOn ? <ItemGroup testID={`${testID}.defaults`} title={t('newApp.deploy.plan.howTitle')}>
        {plan.runs ? <Item testID={`${testID}.runs`} mode="info"
          icon={<Icon name={plan.runs.kind === 'repository' ? 'git-branch' : plan.runs.kind === 'folder' ? 'folder-open' : 'cube'} />}
          title={plan.runs.kind === 'repository' ? t('newApp.deploy.plan.buildsRef', { ref: plan.runs.ref })
            : plan.runs.kind === 'image' ? t('newApp.deploy.plan.runsImage', { image: plan.runs.image })
            : plan.runs.kind === 'app' ? t('newApp.deploy.plan.runsApp', { name: plan.runs.name })
            : plan.runs.kind === 'folder' ? t('newApp.deploy.plan.runsFolder', { folder: plan.runs.folder })
            : t('newApp.deploy.plan.runsCompose')}
          subtitle={runsOn.kind === 'platform' ? t('newApp.deploy.plan.onPlatform', { platform: runsOn.platform, machine: runsOn.machine })
            : t('newApp.deploy.plan.onMachine', { machine: runsOn.machine })} /> : null}
        {folderRows}
        {defaultsRows}
      </ItemGroup> : <ItemGroup testID={`${testID}.defaults`} title={t('projects.deployments.creationReview.title')}
        description={t('projects.deployments.creationReview.description')}>
        {folderRows}
        {defaultsRows}
      </ItemGroup>}
      {review.buildStrategy ? <DeploymentRailpackReviewFacts strategy={review.buildStrategy} testID={`${testID}.railpack`} /> : null}
      {copyIncluded.includes('definition:repository') ? <AttentionBanner testID={`${testID}.copy.repository-storage`}
        title={t('projects.deployments.copy.repositoryStorageUnchecked')} /> : null}
      {review.copy?.storageNotices?.map(({ service, setting }, index) => <AttentionBanner key={`${service}:${setting}`}
        testID={`${testID}.copy.variable-storage.${index}`}
        title={t('projects.deployments.copy.variableHostFolder', { service, setting })} />)}
      {copyIncluded.length ? <ItemGroup title={t('projects.deployments.copy.include')}>
        {copyIncluded.map((value, index) => <Item key={`${value}:${index}`} mode="info" title={deploymentCopyReviewLabel(value)} />)}
      </ItemGroup> : null}
      {review.copy?.omitted.length ? <ItemGroup title={t('projects.deployments.copy.omit')}>
        {review.copy.omitted.map((value, index) => <Item key={`${value}:${index}`} mode="info" title={deploymentCopyReviewLabel(value)} />)}
      </ItemGroup> : null}
      {review.template ? <DeploymentTemplateFacts review={review.template} serverId={props.serverId} testID={`${testID}.template`} />
        : props.authoredCompose ? <DeploymentAddPortsFacts document={props.authoredCompose}
          serverId={props.serverId} machineId={review.creationDefaults.values.controllerMachineId ?? null}
          testID={`${testID}.ports`} /> : null}
      {props.cost ? <ItemGroup testID={`${testID}.cost`} title={t('newApp.deploy.plan.costTitle')}><SectionContentRow>
        {props.cost}
      </SectionContentRow></ItemGroup> : null}
      {plan ? <ItemGroup title={t('newApp.deploy.plan.nextTitle')}><SectionContentRow>
        <SetupSteps testID={`${testID}.next`} steps={deploymentCreationNextSteps(plan)} />
      </SectionContentRow></ItemGroup> : null}
    </>}
  </>;
}

/** Render the host's copy facts with the same labels used by the deployment pages. */
function deploymentCopyReviewLabel(value: string): string {
  if (value.startsWith('data:')) {
    const data = /^data:(.+):(restoreBackup|createEmpty|reuse|omit)$/u.exec(value);
    const name = data?.[1];
    if (!name) return t('projects.deployments.copy.dataOmit');
    switch (data?.[2]) {
      case 'restoreBackup': return t('projects.deployments.copy.reviewDataRestore', { name });
      case 'createEmpty': return t('projects.deployments.copy.reviewDataEmpty', { name });
      case 'reuse': return t('projects.deployments.copy.reviewDataReuse', { name });
      case 'omit': return t('projects.deployments.copy.reviewDataOmit', { name });
    }
  }
  const exportedService = /^serviceExport:(.+)$/u.exec(value)?.[1];
  if (exportedService !== undefined) return t('projects.deployments.copy.reviewServiceExport', { name: exportedService });
  const rollbackCount = /^retainPreviousDeployments:copy:(\d+)$/u.exec(value)?.[1];
  if (rollbackCount !== undefined) return t('projects.deployments.copy.reviewRetained', { count: Number(rollbackCount) });
  switch (value) {
    case 'definition:stored': return t('newApp.deploy.plan.runsCompose');
    case 'definition:repository': return t('projects.sources.repositoryTitle');
    case 'retainPreviousDeployments:copy': return t('projects.deployments.keptForRollback');
    case 'ownServer': return t('projects.deployments.copy.reviewOwnServer');
  }
  // Binding review facts carry the stored identity followed by the reviewed choice.
  // Keep the full identity as the row key, and use the variable name or registry origin as its title.
  const encoded = /^binding:(\[.*\])(?::[a-zA-Z]+)?$/u.exec(value)?.[1];
  if (!encoded) return value;
  try {
    const identity: unknown = JSON.parse(encoded);
    if (Array.isArray(identity) && identity.length === 3
      && (identity[0] === 'variable' || identity[0] === 'registry') && typeof identity[2] === 'string') return identity[2];
    // A backup credential is named by its role ("Repository password"), never its stored identity (R15-D9).
    if (Array.isArray(identity) && identity.length === 3 && identity[0] === 'backupDestination' && typeof identity[2] === 'string') {
      return deploymentBackupCredentialLabel(identity[2]);
    }
  } catch { /* Preserve facts from older or unrecognized review producers. */ }
  return value;
}

function DeploymentTemplateFacts(props: Readonly<{
  review: DeploymentTemplateInstantiationReviewV1;
  serverId?: string | null;
  testID: string;
}>) {
  const { review, testID } = props;
  return <>
    <ItemGroup title={t('capabilities.store.appPage.reachTitle')}>
      <Item mode="info" title={t('projects.deployments.review.servicesTitle')} subtitle={review.services.join(', ')} />
      {review.profiles.length ? <Item mode="info" title={t('projects.deployments.editors.definitionProfiles')} subtitle={review.profiles.join(', ')} /> : null}
      {review.bindings.length ? <Item mode="info" title={t('projects.deployments.variablesTitle')} subtitle={review.bindings.map(binding => binding.name).join(', ')} /> : null}
      {review.generatedSecrets.length ? <Item mode="info" title={t('capabilities.store.appPage.secretsTitle', { count: review.generatedSecrets.length })}
        subtitle={review.generatedSecrets.map(secret => secret.name).join(', ')} /> : null}
      {review.domains.map(domain => <Item key={domain.key} mode="info" title={domain.hostname}
        subtitle={t('capabilities.store.appPage.addressBody', { service: domain.service, port: domain.containerPort })} />)}
    </ItemGroup>
    {review.firstRunSetup ? <AttentionBanner testID={`${testID}.first-run`} title={t('capabilities.store.appPage.firstRunTitle')}
      description={t('capabilities.store.appPage.firstRunBody')} /> : null}
    {review.capacity?.filter(capacity => capacity.state === 'shortfall').map(capacity => <AttentionBanner key={capacity.resource}
      testID={`${testID}.capacity.${capacity.resource}`} title={t(capacity.resource === 'memoryBytes'
        ? 'projects.deployments.addShortMemory' : 'projects.deployments.addShortDisk')} />)}
    {review.document ? <DeploymentAddPortsFacts document={review.document} services={review.services}
      serverId={props.serverId ?? null} machineId={review.creationDefaults?.values.controllerMachineId ?? null}
      testID={`${testID}.ports`} /> : null}
    {review.document ? <ItemGroup title="compose.yaml"><SectionContentRow>
      <CodeBlockView code={review.document} language="yaml" wrap />
    </SectionContentRow></ItemGroup> : null}
    {review.publicFiles?.map(file => <ItemGroup key={file.path} title={file.path}><SectionContentRow>
      <CodeBlockView code={file.content} wrap />
    </SectionContentRow></ItemGroup>)}
    {review.repositoryChange?.files.map(file => <ItemGroup key={file.path} title={file.path}><SectionContentRow>
      <DiffViewer mode="text" oldText={file.before ?? ''} newText={file.content ?? ''} filePath={file.path} />
    </SectionContentRow></ItemGroup>)}
  </>;
}

/** The reboot owner already gathered these facts. Reading them never re-probes or re-admits the Machine. */
function PreparedMachineRebootFacts(props: Readonly<{ review: Readonly<Record<string, unknown>>; serverId: string | null; testID: string }>) {
  const { review } = props;
  const references = React.useMemo(
    () => MachineDeploymentReferencesResultV1Schema.safeParse(review.deploymentReferences),
    [review.deploymentReferences],
  );
  const services = React.useMemo(
    () => MachineServicesListResultV1Schema.safeParse(review.services),
    [review.services],
  );
  const environmentIds = React.useMemo(() => references.success
    ? references.data.references.filter(reference => !reference.name).map(reference => reference.id) : [], [references]);
  const { binding } = useServerCredentialAccountScopeBinding(environmentIds.length > 0 ? props.serverId : null);
  const presented = useLayoutPresentationActive();
  const demand = React.useMemo(() => ({ mounted: true, visible: presented, focused: presented }), [presented]);
  const deploymentController = useDeploymentAccountController(binding, environmentIds.length > 0, demand);
  const environmentTitles = useDeploymentEnvironmentTitles(deploymentController, environmentIds, demand);
  const machine = useServerScopedMachineLabel(props.serverId,
    typeof review.machineId === 'string' ? review.machineId : null) ?? t('common.unknown');
  return <>
    <ItemGroup title={t('machineServices.roles.title')}>
      {!references.success || references.data.coverage === 'partial' ? <AttentionBanner testID={`${props.testID}.roles-unavailable`}
        title={t('machineServices.roles.unavailable', { machine })} /> : null}
      {references.success ? references.data.references.map(reference => <Item key={reference.id} mode="info"
        title={reference.name || environmentTitles.get(reference.id) || t('common.unknown')}
        subtitle={MACHINE_DEPLOYMENT_ROLES.filter(role => reference.deploymentRoles?.includes(role)).map(role => t(`machineServices.roles.role.${role}`)).join(' · ')} />) : null}
    </ItemGroup>
    <ItemGroup title={t('projects.deployments.review.servicesTitle')}>
      {!services.success || services.data.kind === 'unavailable' ? <AttentionBanner testID={`${props.testID}.services-unavailable`}
        title={t('common.unavailable')} /> : services.data.services.map(service => <Item key={service.serviceId} mode="info"
          title={machineServiceDisplayName(service)} subtitle={t(`machineServices.state.${service.state}`)} />)}
    </ItemGroup>
  </>;
}
