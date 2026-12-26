import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import { projectMachineInstallationRecipient, readStoredEnrolledInstallationBinding } from "@/app/machines/installationProof";
import { isArmedActionV1 } from '@happier-dev/protocol/automations/armedActionCommitmentV1';
import { decodeCanonicalBase64UrlFixedLength } from '@happier-dev/protocol/machines/peer/mediation/strictBase64Url';
import { isManagedEnrollmentPolicyChildActionIdV1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { readAdmittedManagedCreationChildInTx, type ManagedCreationChildAdmission, type ManagedCreationEnrollmentPolicy } from '@/app/auth/externalActionManagedAdmission';
import { MACHINE_ADMIN_ACCESS_SET_ACTION_ID_V1 } from '@happier-dev/protocol/machines/adminAccessActionIdsV1';
import { MACHINE_AGENT_ISOLATION_PREVIEW_ACTION_ID_V1, MACHINE_AGENT_ISOLATION_SET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/machine/agentIsolationActionIdsV1';
import { MACHINE_SETUP_APPLY_ACTION_ID_V1, SESSION_SPAWN_MACHINE_SETUP_CHILDREN_V1, isManagedEnrollmentRecoveryChildV1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { isUsageAppCallsReadParentActionIdV1 } from '@happier-dev/protocol/usage/usageActionIdsV1';
import { ACTION_INVOKE_ACTION_ID_V1, EXECUTION_RUN_SEND_ACTION_ID_V1, REVIEW_START_ACTION_ID_V1, SESSION_INPUT_RESULT_GET_ACTION_ID_V1, SESSION_MESSAGE_SEND_ACTION_ID_V1, SESSION_OPEN_ACTION_ID_V1, SESSION_STOP_ACTION_ID_V1, isBackgroundRunRequestV1, isScopedSessionStartActionIdV1 } from '@happier-dev/protocol/actions/actionIds';
import { readExternalActionRequestPrincipal } from './requestPrincipal';
import { isSessionSpawnNewHomeActionInputV2 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { SessionStopInputSchema } from '@happier-dev/protocol/actions/specs/session/control';
import { buildSessionStopHoldV1 } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';
import { SessionOpenInputSchema, SessionSpawnNewApiInputSchema } from '@happier-dev/protocol/actions/specs/session/lifecycle';
import { isHeadlessSessionOpenResumeInputV1 } from '@happier-dev/protocol/actions/sessionOpenDestination';
import { SessionSendMessagePublicInputSchema } from '@happier-dev/protocol/actions/specs/session/messages';
import { SessionInputEnqueueResultV1Schema } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { executeAdmittedHomeCloudSend } from '@/app/session/cloud/executeAdmittedHomeCloudSend';
import { readRetainedHomeCloudAction } from '@/app/session/cloud/readRetainedHomeCloudAction';
import { reopenAdmittedHomeCloudSession, wakeIdleHomeCloudSession } from '@/app/session/cloud/reopenAdmittedHomeCloudSession';
import { readEncryptionFeatureEnv } from '@/app/features/catalog/readFeatureEnv';
import { readRequestHomeEnv } from '@/app/home/settings/requestHomeEnv';
import { readDeploymentCredentialCustody } from '@/app/deployments/privateBroker/submitPrivateBrokerOperation';
import { startAdmittedHomeCloudSession } from '@/app/session/cloud/commitAdmittedHomeCloudStart';
import { captureHomeCloudActionRequester, projectHomeCloudActionContext } from '@/app/session/cloud/homeCloudRequester';
import { isPluginError } from '@happier-dev/protocol/plugins/errors';
import { admitRequestedSessionEncryptionMode } from '@/app/session/create/prepareLayout1SessionCreate';
import { admitHeadlessAction } from './headlessActionAdmission';
import { executeAdmittedHomeDomainAction, executeAdmittedWorkflowRunCancelAction } from './executeAdmittedHomeDomainAction';
import { executeHomeAccountRead, resolveHomeAccountRead } from './executeHomeAccountRead';
import { API_TOKEN_PRESENT_USER_REFUSAL } from '@happier-dev/protocol/auth/accountApiTokenCredentialV1';
import { evaluateApiTokenGrantV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { readExternalActionMachineRuntimeDemandV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { isExternalActionHomeRelayAccountEligible, isExternalActionManagedWakeRootV1, projectExternalActionRunNowAutomationIdV1, readExternalActionPatAdmissionSurfaceV1, readForeignSessionCollectorRelaySourceV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { DEPLOYMENT_DEPLOY_ACTION_ID_V1, isDeploymentRolloutActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { isExactDeploymentBuildLogCarrierAdmissionV1, isSessionDeploymentTelemetryReadAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { isNewDeploymentOrBotWorkEnabled } from './actionFeatureAdmission';
import { ExternalActionTokenSessionInvocationRecipientV1Schema, ExternalActionTokenSessionInvocationSelectionV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { bindManagedRunStartV1 } from '@happier-dev/protocol/machines/managed/agentStartV1';
import { isApiTokenSessionInputTargetV1, isOriginalSessionInputAccountActionCustody } from '@happier-dev/protocol/actions/externalActionBindingAuthority';
import { isExternalActionInvocationTransportFrameV2 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { createSessionDataKeyEnvelopeViewerSelect, projectViewerSessionDataKey } from '@/app/session/encryption/sessionDataKeyEnvelopePersistence';
import { Buffer } from "node:buffer";
import { MANAGED_MACHINE_CREATION_CHILD_ACTION_IDS_V1, matchesManagedMachineEnrollmentAdminAccessV1, resolveManagedMachineEnrollmentAdminAccessV1,
    matchesManagedMachineEnrollmentAgentIsolationV1, resolveManagedMachineEnrollmentAgentIsolationV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { MachineAdminAccessSetInputV1Schema, MachineAgentIsolationPreviewInputV1Schema, MachineAgentIsolationSetInputV1Schema } from '@happier-dev/protocol';
import { randomUUID } from "node:crypto";
import { timeWebLatencyPhase, withWebLatencyTrace } from '@/utils/webLatencyTrace';

import type { FastifyReply, FastifyRequest } from "fastify";
import type { ExternalActionHandoffWorkspaceTargetAdmissionV1, ExternalActionTargetRefusalPhase } from '@happier-dev/protocol/actions/externalActionApi';
import type { MachineAvailabilityDiagnosticV1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { projectActionFailureCauseV1, type ActionExecuteResult, type ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { actionInputValidationFailure } from '@happier-dev/protocol/actions/executor/actionInputValidation';

import { EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HTTP_PATH_TEMPLATE_V1, EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_VERIFY_HTTP_PATH_TEMPLATE_V1, EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1, ExternalActionActionIdV1Schema, EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER, ExternalActionExecutionAuthorizationRequestV1Schema, externalActionExecutionAuthorizationRequestSchemaForActionV1, ExternalActionRequestEnvelopeSchema, isExternalActionRequestWithinLimit, isExternalActionRequestVersionAllowedForAccountModeV1, type ExternalActionCredentialScopeDiagnosticV1, type ExternalActionServerPrincipalV1, type ExternalActionExecutionAuthorizationBindingV1, type ExternalActionRequestEnvelope, type PreparedExternalActionResponseEnvelope, projectExternalActionHttpError, projectExternalActionResponseEnvelopeV1, type ExternalActionHttpErrorCode, prepareExternalActionResponseEnvelopeV1, readExternalActionProtectedRequestId } from '@happier-dev/protocol/actions/externalActionApi';
import { computeExternalActionRequestEnvelopeDigestV1, EXTERNAL_ACTION_HTTP_BODY_HEADER_V1, HandoffFiniteCarrierClaimV1Schema, OwnedHandoffFiniteCarrierClaimV1Schema } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { projectExternalActionPendingResetStartEnvelopeAdmissionV1, projectExternalActionApprovalDecisionEnvelopeAdmissionV1,
    projectExternalActionPresetPreparationEnvelopeAdmissionV1,
    projectExternalActionDeploymentReadEnvelopeAdmissionV1, projectExternalActionDeploymentPreparationEnvelopeAdmissionV1,
    projectExternalActionDeploymentNativeEnvelopeAdmissionV1,
    projectExternalActionDeploymentLinkEnvelopeEnvironmentIdV1, projectExternalActionDeploymentLinkEnvelopeReplacementV1,
    projectExternalActionDeploymentMetadataEnvelopeEnvironmentIdV1, projectExternalActionDeploymentMetadataEnvelopeReceiptIdV1,
    projectExternalActionRegistryAppUpdateEnvelopeAdmissionV1,
    projectExternalActionProjectSessionDefaultsEnvelopeAdmissionV1,
    projectExternalActionProjectSourceCheckoutEnvelopeIdV1,
    readExternalActionProjectSourceSetupEnvelopeV1,
    projectExternalActionGitHubAppCloneEnvelopeSelectionV1,
    projectExternalActionDiscussionEnvelopeOperandsV1, projectExternalActionSessionBatchEnvelopeOperandsV1, isExternalActionWorkflowActionIdV1,
    projectExternalActionContributedActionEnvelopeV1, projectExternalActionTeamQuotaEnvelopeResourceIdV1,
    projectExternalActionTerminalSessionBindingV1 } from '@happier-dev/protocol/actions/externalActionApi';

import {
    resolveCommittedExternalActionInputMachine, type ExternalActionDaemonDispatcher,
} from "@/app/api/socket/externalActionDispatcher";
import { ExternalActionAdmissionUnexpectedError } from '@/app/machines/managed/managedAcquire';
import { resolveApiHotEndpointRateLimit } from "@/app/api/utils/apiRateLimitCatalog";
import { auth, ApiTokenOperationError, type AdmittedHttpSessionSource } from "@/app/auth/auth";
import { readActiveMachineAdmissionInTx, readRestrictedTargetForAccountCustody, resolveEffectiveMachineAccessClassInTx, resolveMachineAdmission, readAccessibleMachineOpeningsInTx, type MachineAdmissionInput } from "@/app/machines/machineAccess";
import { classifyMachineAvailabilityState } from "@/app/machines/machineStateGuards";
import { getOrCreateServerIdentityId } from "@/app/serverIdentity/serverIdentity";
import { db } from "@/storage/db";
import { readRetainedSessionMachineBinding } from "@/app/session/messages/sessionInputAdmission";
import { resolveEffectiveAccountEncryptionModeFromAccountRow } from '@/app/encryption/accountEncryptionMode';
import { MachineSetupApplyInputV1Schema, MachineSetupPlanInputV1Schema, ManagedMachineActionIdV1Schema } from '@happier-dev/protocol/machines/managed/actionsV1';
import { projectManagedMachineSetupCreationSourcesV1 } from '@happier-dev/cli-common/machines/managed';
import { computeActionInputApprovalDigestV1 } from '@happier-dev/protocol/actions/decisionAuthority';
import { SERVER_HTTP_REQUEST_MAX_BODY_UTF8_BYTES_V1 } from '@happier-dev/protocol/server/http/requestBodyBoundsV1';
import { ActionIdSchema, SESSION_HANDOFF_PREPARE_TARGET_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1, WORKFLOW_RUN_CANCEL_ACTION_ID_V1, WORKFLOW_RUN_START_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { isManagedCreationContinuationRootV1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { USAGE_PRICE_ACTION_IDS } from '@happier-dev/protocol/usage/usageActionIdsV1';
import { isHomeClearInputActionSpecV1 } from '@happier-dev/protocol/actions/homeDomainActionFamily';
import { resolveExternalActionTargetFromInputV1 } from '@happier-dev/protocol/actions/externalActionTargetSelectors';
import { getActionSpec, isPluginProvenanceOnlyActionId, PublicActionIdSchema, resolveActionExecutionPlacementForInput, SignedRootActionIdSchema } from '@happier-dev/protocol/actions/actionSpecs';
import { verifyMachineInstallationProof } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { isPlainDeploymentReadInvocationTransportV1, isRestrictedDeploymentCarrierCodecV1, projectManagedCreationContinuationV1, SessionRequesterHandoffBootstrapRpcRequestV1Schema } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { projectManagedWorkflowGuestProjectV1 } from '@happier-dev/protocol/sessions/creation/sessionProjectFilesOpenV1';
import { readCurrentSessionActionRpcSourceBinding } from '@/app/api/socket/sessionScopedBinding';
import { narrowCredentialAuthority } from '@/app/auth/effectiveCredentialAuthority';
import { AUTHORITY_CEILING_HEADER_V1 } from '@happier-dev/protocol/actions/invocationAuthority';
import { inReadSnapshot } from '@/storage/inTx';
import { readCurrentAccountResourceRecipientsInTx } from '@/app/encryption/accountContentKeyAdmission';
import { readRestrictedRequesterAccountRefusalV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { readCurrentManagedFiniteWakeCustodyInTx } from '@/app/machines/managed/managedWake';
import { verifyCurrentExternalActionPrincipal, verifyCurrentExternalActionPrincipalInTx,
    admitsManagedExecRoot, isOriginalAccountExecutionAction, isOriginalAccountHandoffAction, resolveExternalActionExecutionMachineAdmissionInTx,
    readExternalActionSessionSpawnAdmission,
    readCurrentExternalActionHandoffBindingInTx, hasCurrentExternalActionSessionSource,
    isExternalActionAuthorizationBoundToEnvelope, projectExternalActionBoundPrincipal, readExternalActionBindingAuthority,
    hasCurrentExternalActionWorkflowOriginInTx,
    verifyWorkflowExternalActionRequesterAuthorization,
    projectExternalActionMachineAdmissionRefusalCause, refuseExternalActionExecutionRequest,
    projectExternalActionMintInput, type WorkflowExternalActionAdmission } from '@/app/auth/externalActionExecutionAuthorization';
import { projectExternalActionHttpFailureV1, projectExternalActionMachineReachDeniedV1, type ExternalActionAuthorizationRefusalPhase } from '@happier-dev/protocol/actions/externalActionHttpError';
import { HOME_AUTHORIZATION_FAILURE_PHASE_PREFIX_V1 } from '@happier-dev/protocol/actions/externalActionAuthorizationRefusalPhase';
import { readExternalActionMachineReachTargetV1 } from '@happier-dev/protocol/actions/agentStartActions';
import { endsMachineProcessesActionV1 } from '@happier-dev/protocol/actions/specs/machineProcessesActionIdsV1';
import { readMachineDriveCallerId, readMachineDriveRefusalInTx } from '@/app/machines/machineDriveReach';
import { readAutomationRunNowMachineReachRefusalInTx } from '@/app/automations/automationRunAdmissionService';
import { readSessionMachineDriveRefusalInTx } from '@/app/session/access/sessionAccess';
import { ManagedMachineError, hasBoundManagedLifecycle, readManagedAdmissionState, readManagedEnrollmentAccountId, readManagedCreationSetup, projectManagedMachine, requireCurrentManagedMachineInTx, readHeldRunStart, readManagedMachineInTx, sameManagedInput, readManagedController, readPlainPresetEnrollmentIdentity, type StoredManagedMachine } from '@/app/machines/managed/managedRows';
import { logUnexpectedRequestError } from '@/app/api/utils/logUnexpectedRequestError';
import { isMachineCliSignIn } from '@/app/auth/accountSignIns';
import { isDirectMachineSignIn, isNonMachinePresentUserSignIn, isVerifiedPresentPersonRequest } from '@/app/api/utils/requirePresentUser';
import { readDatabaseErrorCode } from '@/storage/transactionErrors';
import { projectUnexpectedActionFailureV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readExternalActionManagedRecoveryAdmission, readExternalActionManagedControlAdmission } from '@/app/auth/externalActionManagedAdmission';
import { prepareManagedCredentialDeliveryForAction, readManagedCredentialDeliveryAuthorityInTx } from '@/app/machines/managed/credentialDeliveryAdmission';
import { verifyExternalActionMachineRpcExecution } from '@/app/auth/externalActionExecutionAuthorization';
import { readAdmittedExternalActionHandoffMachineInTx } from '@/app/auth/externalActionHandoffAdmission';
import { parseActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { PQ_ACCOUNT_FOREIGN_MACHINE, createTeamPresetEncryptedAccountFailure } from '@happier-dev/protocol/sessions/creation/sessionMachineEncryptionAdmission';
import { verifyRestrictedSpawnSessionRecipientV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1';
import type { ExternalActionSubmittedUnknownCauseV1 } from '@happier-dev/protocol/actions/externalActionApi';

import type { Fastify } from "../../types";

type ExternalActionRouteParams = Readonly<{
    actionId: string;
}>;

function readVerifiedPresentAccountCredential(
    request: FastifyRequest,
    actionId: string,
    requestPrincipal: ExternalActionServerPrincipalV1 | null,
    principal: ExternalActionServerPrincipalV1,
): true | undefined {
    return (actionId === SESSION_MESSAGE_SEND_ACTION_ID_V1 || actionId === SESSION_SPAWN_NEW_ACTION_ID_V1)
        && requestPrincipal === principal && 'authentication' in principal
        && isVerifiedPresentPersonRequest(request)
        ? true : undefined;
}

/** Only the member whose Account a computer somebody else manages uses may ask for its second sign-in, and only in person. */
async function admitsManagedSignInAgain(request: FastifyRequest, accountId: string, managedId: string): Promise<boolean> {
    if (!isVerifiedPresentPersonRequest(request)) return false;
    const row = await db.managedMachine.findUnique({ where: { id: managedId } });
    return !!row?.controllerMachineId && row.custodianAccountId !== accountId && readManagedEnrollmentAccountId(row) === accountId;
}

function readExternalActionRouteRequestId(body: unknown): string | undefined {
    const envelope = ExternalActionRequestEnvelopeSchema.safeParse(body && typeof body === 'object'
        && 'envelope' in body ? body.envelope : body);
    return envelope.success ? envelope.data.requestId : undefined;
}

/** The Machine on which this Action ends running work. The daemon there decides whose work it is. */
function readEndedWorkMachineId(actionId: string, target: ReturnType<typeof readExternalActionMachineReachTargetV1>): string | null {
    return target?.kind === 'machine' && endsMachineProcessesActionV1(actionId) ? target.machineId : null;
}

/** The person's own Session a start moves, and the Machine it stands on now. */
async function readMovedSession(accountId: string, sessionId: string, toMachineId: string, encryptionMode: 'plain' | 'e2ee'): Promise<ExternalActionExecutionAuthorizationBindingV1['movesSession'] | null> {
    const session = await db.session.findFirst({ where: { id: sessionId, accountId, encryptionMode, archivedAt: null,
        currentStorageState: { not: 'machine_only' } },
        select: { id: true, accountId: true, seq: true, runtimeMachineTarget: true } });
    const placement = session && readRetainedSessionMachineBinding(session);
    return placement && placement.machineId !== toMachineId
        ? { sessionId, fromMachineId: placement.machineId, fromInstallationId: placement.installationId, atSeq: session.seq } : null;
}

/** Both public dispatch and proof issuance consume the same installed Session provenance. */
async function readInstalledSessionRequestPrincipal(
    app: Fastify,
    actionId: string,
    body: ReturnType<typeof ExternalActionExecutionAuthorizationRequestV1Schema.parse>,
    principal: ExternalActionServerPrincipalV1,
): Promise<Readonly<{
    principal: Extract<ExternalActionServerPrincipalV1, { sessionActionOrigin: unknown }>;
    admittedSource?: AdmittedHttpSessionSource;
}> | 'access_removed' | null> {
    const origin = body.sessionActionOrigin;
    const source = body.sessionActionSource;
    if (!origin || !source || !body.installationProof || !('authentication' in principal)) return null;
    const builtInAction = ActionIdSchema.safeParse(actionId);
    if (builtInAction.success && getActionSpec(builtInAction.data).originalExecution?.nativePurpose === 'session_board_write' && (body.envelope.target?.kind !== 'session'
        || body.envelope.target.sessionId !== origin.caller.sessionId || body.machineId !== source.machineId)) return null;
    const sourceMachine = await db.machine.findUnique({ where: { id: source.machineId },
        select: { installationPublicKey: true } });
    if (!sourceMachine?.installationPublicKey
        || !verifyMachineInstallationProof({ publicKey: sourceMachine.installationPublicKey,
            proof: body.installationProof, payload: { version: 1, accountId: principal.accountId, ...source,
                externalActionOrigin: { homeId: await getOrCreateServerIdentityId(), actionId,
                    requestId: body.envelope.requestId!,
                    requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(body.envelope), origin } } })) return null;
    const sourceBinding = { accountId: principal.accountId, ...source, sourceSessionId: origin.caller.sessionId };
    const sourceState = await readCurrentSessionActionRpcSourceBinding({ ...sourceBinding,
        ...(body.envelope.target?.kind === 'session' ? { targetSessionId: body.envelope.target.sessionId } : {}),
        resolveCurrentSessionMachine: app.resolveCurrentSessionMachine });
    let sourceCurrent = sourceState === 'available';
    if (!sourceCurrent && actionId === 'machines.managed.credentials.install') {
        try {
            const projection = readExternalActionManagedRecoveryAdmission(actionId, body.envelope);
            sourceCurrent = projection?.actionId === actionId && projection.input.operation === 'release'
                && await inReadSnapshot(tx => readManagedCredentialDeliveryAuthorityInTx(tx, { actorAccountId: principal.accountId,
                    machineId: body.machineId, request: projection.input,
                    authentication: { env: process.env, authority: 'account_automation',
                        authenticationEvidence: principal.authentication.evidence },
                    sessionActionOrigin: origin, sessionActionSource: source })) !== null;
        } catch (error) {
            if (error instanceof ManagedMachineError) return null;
            throw error;
        }
    }
    const authority = narrowCredentialAuthority(principal.authority, 'account_automation');
    if (authority !== 'account_automation') return null;
    if (!sourceCurrent) return sourceState === 'access_removed' ? sourceState : null;
    return {
        principal: { ...principal, authority, sessionActionOrigin: origin },
        // Managed release can succeed without a live Session publisher.
        ...(sourceState === 'available' ? { admittedSource: { ...sourceBinding, requestId: origin.requestId } } : {}),
    };
}

/** FIN provenance is signed by its assigned executor, then read from Home's Run. */
async function readInstalledWorkflowRequestPrincipal(actionId: string,
    body: ReturnType<typeof ExternalActionExecutionAuthorizationRequestV1Schema.parse>,
    principal: ExternalActionServerPrincipalV1): Promise<Readonly<{ principal: ExternalActionServerPrincipalV1;
        workflowAdmission?: WorkflowExternalActionAdmission }> | null> {
    const origin = body.workflowActionOrigin;
    if (!origin || !body.installationProof || !('authentication' in principal)) return null;
    const homeId = await getOrCreateServerIdentityId();
    const source = await db.machine.findFirst({ where: { id: body.machineId,
        revokedAt: null, replacedByMachineId: null }, select: { accountId: true, installationId: true, installationPublicKey: true } });
    if (!source?.installationId || !source.installationPublicKey
        || !body.executionAuthorization && source.accountId !== principal.accountId
        || !verifyMachineInstallationProof({ publicKey: source.installationPublicKey, proof: body.installationProof,
            payload: { version: 1, accountId: principal.accountId, machineId: body.machineId, installationId: source.installationId,
                externalActionOrigin: { homeId, actionId, requestId: body.envelope.requestId!,
                    requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(body.envelope), origin } } })) return null;
    const workflowAdmission = body.executionAuthorization ? await verifyWorkflowExternalActionRequesterAuthorization({
        authorization: body.executionAuthorization, actionId, origin, publisherAccountId: principal.accountId,
        publisherCustodianAccountId: source.accountId,
        publisherMachineId: body.machineId, publisherInstallationId: source.installationId,
        target: body.envelope.target,
        preparationAdmission: projectExternalActionDeploymentPreparationEnvelopeAdmissionV1({ actionId, envelope: body.envelope }),
        deploymentNativeAdmission: projectExternalActionDeploymentNativeEnvelopeAdmissionV1({ actionId, envelope: body.envelope }),
        ...(actionId === DEPLOYMENT_DEPLOY_ACTION_ID_V1 && body.envelope.v === 1 ? { deploymentDeployInput: body.envelope.input } : {}),
    }) : null;
    const requester = workflowAdmission?.principal ?? (body.executionAuthorization ? null : principal);
    if (!requester || !await hasCurrentExternalActionWorkflowOriginInTx(db, { accountId: requester.accountId, machineId: body.machineId,
            serverIdentityId: homeId, authentication: principal.authentication,
            ...(workflowAdmission ? { admittedMachineRole: workflowAdmission.binding.admittedMachineRole } : {}),
            deploymentNativeAdmission: projectExternalActionDeploymentNativeEnvelopeAdmissionV1({ actionId, envelope: body.envelope }),
            deploymentReadAdmission: projectExternalActionDeploymentReadEnvelopeAdmissionV1({ actionId, envelope: body.envelope }),
            deploymentMetadataEnvironmentId: projectExternalActionDeploymentMetadataEnvelopeEnvironmentIdV1({ actionId, envelope: body.envelope }),
            deploymentPreparationAdmission: projectExternalActionDeploymentPreparationEnvelopeAdmissionV1({ actionId, envelope: body.envelope }),
            ...(actionId === 'deployments.targets.link' ? { deploymentLinkAdmission: {
                environmentId: projectExternalActionDeploymentLinkEnvelopeEnvironmentIdV1({ actionId, envelope: body.envelope }) ?? '',
                replacement: projectExternalActionDeploymentLinkEnvelopeReplacementV1({ actionId, envelope: body.envelope }) } } : {}),
            publisherMachineId: body.machineId, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(body.envelope),
            ...(body.envelope.idempotencyKey === undefined ? {} : { idempotencyKey: body.envelope.idempotencyKey }),
            actionId, requestId: body.envelope.requestId!, workflowActionOrigin: origin,
            target: body.envelope.target ?? { kind: 'machine', machineId: body.machineId } })) return null;
    if (workflowAdmission) return { principal: requester, workflowAdmission };
    return { principal: { accountId: principal.accountId, authority: 'account_automation', authentication: principal.authentication,
        workflowActionOrigin: origin } };
}

async function verifyExternalActionExecutionAuthorizationRoute(
    request: FastifyRequest<{ Params: ExternalActionRouteParams; Body: unknown }>,
    reply: FastifyReply,
): Promise<FastifyReply> {
    reply.header("cache-control", "no-store");
    if (request.externalActionExecutionAuthorized !== true) {
        return sendExternalActionJson(reply, 401, { error: "invalid_token" });
    }
    const verification = request.externalActionCurrentnessResponse;
    if (!verification) {
        return sendExternalActionHttpError(reply, "invalid_envelope");
    }
    return reply.send({ ok: true, ...verification });
}

export type RegisterExternalActionRoutesDependencies = Readonly<{
    dispatch?: ExternalActionDaemonDispatcher;
}>;

function sendExternalActionJson(reply: FastifyReply, statusCode: number, payload: unknown): FastifyReply {
    const serialized = JSON.stringify(payload);
    const body = typeof serialized === "string" ? serialized : "null";
    return sendExternalActionSerializedJson(reply, statusCode, body, Buffer.byteLength(body, "utf8"));
}

function sendExternalActionSerializedJson(
    reply: FastifyReply,
    statusCode: number,
    body: string,
    byteLength: number,
): FastifyReply {
    return reply
        .code(statusCode)
        .header("cache-control", "no-store")
        .header("content-type", "application/json; charset=utf-8")
        .header("content-length", String(byteLength))
        .send(body);
}

function sendExternalActionResponse(
    reply: FastifyReply,
    prepared: PreparedExternalActionResponseEnvelope,
): FastifyReply {
    return sendExternalActionSerializedJson(reply, 200, prepared.body, prepared.byteLength);
}

function sendExternalActionHttpError(
    reply: FastifyReply,
    code: ExternalActionHttpErrorCode,
    requestId?: string,
    managedAdmission?: Readonly<{ managedId: string }>,
    credentialScopeDiagnostic?: ExternalActionCredentialScopeDiagnosticV1,
    phase?: ExternalActionTargetRefusalPhase,
    machineAvailabilityDiagnostic?: MachineAvailabilityDiagnosticV1,
    failureCause?: ActionFailureCauseV1,
): FastifyReply {
    const error = projectExternalActionHttpError(code, requestId, managedAdmission, credentialScopeDiagnostic, phase,
        machineAvailabilityDiagnostic, failureCause);
    return sendExternalActionJson(reply, error.statusCode, error.payload);
}

/**
 * A Home credential-scope refusal names the admission location that refused, on the reply and in
 * one warn with only that phase and the redacted route; never tokens, roots or Action input.
 */
function sendExternalActionCredentialScopeRefusal(reply: FastifyReply, request: FastifyRequest,
    authorizationRefusal: ExternalActionAuthorizationRefusalPhase, requestId?: string, source?: 'mint',
    diagnostic?: ExternalActionCredentialScopeDiagnosticV1): FastifyReply {
    refuseExternalActionExecutionRequest(authorizationRefusal, { method: request.method, path: request.url });
    const code = 'credential_scope_denied';
    const error = projectExternalActionHttpError(code, requestId, undefined, diagnostic);
    const failureCause: ActionFailureCauseV1 | undefined = source === 'mint' ? {
        phase: `${HOME_AUTHORIZATION_FAILURE_PHASE_PREFIX_V1}${authorizationRefusal}`,
        errorClass: 'HttpStatusError', errorCode: code, httpStatus: error.statusCode,
    } : undefined;
    return sendExternalActionJson(reply, error.statusCode, { ...error.payload, authorizationRefusal,
        ...(failureCause === undefined ? {} : { failureCause }) });
}

type RootRelayAdmission = Readonly<{
    kind: 'admitted';
    principal: ExternalActionServerPrincipalV1;
    authorization: NonNullable<ReturnType<typeof ExternalActionExecutionAuthorizationRequestV1Schema.parse>['executionAuthorization']>;
    machineAdmission: NonNullable<Awaited<ReturnType<typeof readActiveMachineAdmissionInTx>>>;
    authenticationEvidence: FastifyRequest['authTokenAuthenticationEvidence'];
    sessionCollectorSource?: NonNullable<FastifyRequest['externalActionSessionCollectorAdmission']>['source'];
}>;

type RootRelayRefusal = Readonly<{
    kind: 'refused';
    refusalCode: ExternalActionHttpErrorCode;
    authorizationRefusal?: ExternalActionAuthorizationRefusalPhase;
    failureCause?: ActionFailureCauseV1;
}>;

/** The relay's typed refusal carries the existing scope code and the deciding phase. */
function refuseRootRelay(authorizationRefusal: ExternalActionAuthorizationRefusalPhase): RootRelayRefusal {
    return { kind: 'refused', refusalCode: 'credential_scope_denied', authorizationRefusal };
}

function sendExternalActionSubmittedUnknown(reply: FastifyReply, requestId: string | undefined,
    cause: ExternalActionSubmittedUnknownCauseV1): FastifyReply {
    // The relay cannot authenticate an Action result after losing the daemon's
    // acknowledgement. Report only transport evidence, retaining uncertainty
    // rather than presenting an RPC refusal as an authenticated Action outcome.
    return reply
        .code(502)
        .header("cache-control", "no-store")
        .send({ error: 'invalid_request', code: 'action_outcome_unknown',
            ...(requestId === undefined ? {} : { requestId }), diagnostic: cause });
}

function isFastifyBodyLimitError(error: unknown): boolean {
    return typeof error === "object"
        && error !== null
        && "code" in error
        && error.code === "FST_ERR_CTP_BODY_TOO_LARGE";
}

function isFastifyExternalActionBodyParseError(error: unknown): boolean {
    return typeof error === "object"
        && error !== null
        && "code" in error
        && (
            error.code === "FST_ERR_CTP_INVALID_JSON_BODY"
            || error.code === "FST_ERR_CTP_EMPTY_JSON_BODY"
            || error.code === "FST_ERR_CTP_INVALID_MEDIA_TYPE"
        );
}

function createRequestLifetime(
    request: FastifyRequest,
    reply: FastifyReply,
): Readonly<{ signal: AbortSignal; dispose: () => void }> {
    const controller = new AbortController();
    const abort = (): void => {
        if (!controller.signal.aborted) {
            controller.abort(new Error("External Action request ended"));
        }
    };
    const abortIfResponseDidNotFinish = (): void => {
        if (!reply.raw.writableEnded) abort();
    };
    request.raw.once("aborted", abort);
    reply.raw.once("close", abortIfResponseDidNotFinish);
    if (request.raw.aborted) abort();
    return {
        signal: controller.signal,
        dispose: () => {
            request.raw.removeListener("aborted", abort);
            reply.raw.removeListener("close", abortIfResponseDidNotFinish);
        },
    };
}

/**
 * A session-bound terminal read root relays under the same Account credential that minted it.
 * Each page runs only the still-active lookup: current grants, the same custody, and the
 * current role, so withdrawn or narrowed access takes effect at the next page.
 */
async function readAdmittedTerminalSessionRelay(request: FastifyRequest, actionId: string,
    body: ReturnType<typeof ExternalActionExecutionAuthorizationRequestV1Schema.parse>,
    root: ExternalActionExecutionAuthorizationBindingV1,
    authorization: RootRelayAdmission['authorization']): Promise<RootRelayAdmission | RootRelayRefusal> {
    const requester = readExternalActionRequestPrincipal(request, actionId, body);
    if (!requester || requester === 'present_user_required' || !('authentication' in requester) || !('authentication' in root)
        || requester.authentication.kind !== 'account' || requester.authentication.tokenEpoch !== root.authentication.tokenEpoch) return refuseRootRelay('principal');
    const principal = projectExternalActionBoundPrincipal(root, requester, request.authAuthority);
    if (!principal) return refuseRootRelay('principal');
    const machineAdmission = await inReadSnapshot(tx => readActiveMachineAdmissionInTx(tx,
        { actorAccountId: root.accountId, machineId: root.machineId }));
    if (!machineAdmission || machineAdmission.installationId !== root.installationId
        || machineAdmission.custodianAccountId !== root.custodianAccountId) return refuseRootRelay('machine_admission_after_principal');
    return { kind: 'admitted', principal, authorization, machineAdmission, authenticationEvidence: request.authTokenAuthenticationEvidence };
}

/** A previously admitted root re-enters only its same original request, without fresh caller claims. */
async function readAdmittedRootRelay(app: Fastify, request: FastifyRequest, actionId: string,
    body: ReturnType<typeof ExternalActionExecutionAuthorizationRequestV1Schema.parse>): Promise<RootRelayAdmission | RootRelayRefusal> {
    const authorization = body.executionAuthorization;
    if (!authorization || body.sessionActionOrigin || body.sessionActionSource || body.installationProof
        || body.workflowActionOrigin || body.managedContinuation || body.handoffContinuation || body.handoffPreflight) return refuseRootRelay('proof_shape');
    const root = await auth.verifyExternalActionExecutionAuthorization(authorization.token);
    if (!root) return refuseRootRelay('authorization_token');
    if (root.serverIdentityId !== await getOrCreateServerIdentityId()) return refuseRootRelay('server_identity');
    if (root.accountId !== request.userId || !isExternalActionHomeRelayAccountEligible(root)) return refuseRootRelay('principal');
    if (authorization.invocationTransportKey && 'credentialId' in root
        && (request.authTokenKind !== 'api_token' || request.apiTokenPrincipal?.credentialId !== root.credentialId
            || !isOriginalSessionInputAccountActionCustody(root) || authorization.requesterAccountContext
            || body.envelope.v !== 2 || !isExternalActionInvocationTransportFrameV2(body.envelope.payload.c, 'current'))) {
        return refuseRootRelay('principal');
    }
    const signedParent = request.externalActionExecutionAuthorizationBinding;
    const usageParent = root.usageCollectorParent;
    if (usageParent && (request.externalActionExecutionAuthorized !== true || request.externalActionEffectActionId !== actionId
        || signedParent?.requestId !== usageParent.requestId
        || signedParent.requestEnvelopeDigest !== usageParent.requestEnvelopeDigest)) return refuseRootRelay('proof_shape');
    // A signed Usage parent can relay only the exact child admitted by its signed HTTP purpose.
    if (!sameManagedInput(root, authorization.binding)
        || !isExternalActionAuthorizationBoundToEnvelope(root, { actionId, machineId: body.machineId, envelope: body.envelope })
        || !usageParent && request.externalActionExecutionAuthorized === true
            && request.headers[EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER] !== authorization.token) return refuseRootRelay('proof_shape');
    const collectorAdmission = request.externalActionSessionCollectorAdmission;
    if (readForeignSessionCollectorRelaySourceV1(root) && !collectorAdmission) return refuseRootRelay('machine_signature');
    const rootAction = PublicActionIdSchema.safeParse(root.actionId);
    // An Action that takes no sign-in can't bring one: its sealer refuses it. A Restricted computer may get it too.
    const bringsNoSignIn = isRestrictedDeploymentCarrierCodecV1(root)
        || rootAction.success && getActionSpec(rootAction.data).originalExecution?.requesterCredentials === 'none';
    if (authorization.requesterAccountContext && !bringsNoSignIn) {
        const effectiveAccessClass = root.restrictedTarget ? 'restricted'
            : root.fullRequesterStart ? 'full'
            : await inReadSnapshot(tx => resolveEffectiveMachineAccessClassInTx(tx, { machineId: root.machineId, actorAccountId: root.accountId }));
        const refusal = readRestrictedRequesterAccountRefusalV1({ ...root,
            restrictedTarget: readRestrictedTargetForAccountCustody(effectiveAccessClass),
        }, 'forwarded_context');
        if (refusal) return { kind: 'refused', refusalCode: refusal.errorCode, failureCause: refusal.failureCause };
    }
    if (request.authTokenLegacy === true && !(isExternalActionWorkflowActionIdV1(actionId) && root.workflowActionOrigin)
        && (request.authTokenKind !== 'account' || !root.sessionActionOrigin || !root.sessionActionSource
            || !('authentication' in root) || root.authentication.kind !== 'account'
            || root.authentication.tokenEpoch !== request.authTokenEpoch)) return refuseRootRelay('principal');
    // A terminal session root was admitted once at mint for this Account, Machine and terminal.
    // Each later page proves the signature, the binding and this request's Account credential,
    // then one still-active Machine access lookup; no new admission or mint.
    if (root.terminalSession) return readAdmittedTerminalSessionRelay(request, actionId, body, root, authorization);
    // Every presentation of a root to the Home, daemon-signed or person-presented,
    // is new work: it passes full admission here before any dispatch.
    // A verified collector relay already established this principal and live
    // Session source. Other presentations use their existing admission path.
    const current = collectorAdmission?.principal ?? await verifyCurrentExternalActionPrincipalInTx(db, root);
    if (!current) return refuseRootRelay('principal');
    if (!collectorAdmission && !await hasCurrentExternalActionSessionSource(root)) {
        return refuseRootRelay('source_after_principal');
    }
    const admission = root.handoffAdmission
        ? await readAdmittedExternalActionHandoffMachineInTx(db, root)
        : await resolveExternalActionExecutionMachineAdmissionInTx(db, { actorAccountId: root.accountId,
            machineId: root.machineId, actionId: root.actionId, executionBinding: root, envelope: body.envelope,
            retainDisconnectedDiagnostic: true,
            authentication: { authenticationAuthority: current.authority, authenticationEvidence: current.authenticationEvidence } });
    if (!admission || admission.kind !== 'admitted' || admission.installationId !== root.installationId
        || admission.custodianAccountId !== root.custodianAccountId
        || !await admitsManagedExecRoot(root)) return refuseRootRelay('machine_admission_after_principal');
    // A person-presented start, restart or retry is new work: it passes the same
    // Environment admission its mint ran, once, before any dispatch.
    let nativeAdmission: ReturnType<typeof projectExternalActionDeploymentNativeEnvelopeAdmissionV1>;
    try { nativeAdmission = projectExternalActionDeploymentNativeEnvelopeAdmissionV1({ actionId, envelope: body.envelope }); }
    catch { return refuseRootRelay('proof_shape'); }
    const { readCurrentDeploymentRootEnvironmentAdmissionInTx } = await import('@/app/deployments/deploymentRootEnvironmentAdmission');
    const principal = projectExternalActionBoundPrincipal(root, current, request.authAuthority);
    if (!principal) return refuseRootRelay('principal');
    const deployment = await readCurrentDeploymentRootEnvironmentAdmissionInTx(db, root, nativeAdmission, current.authenticationEvidence, principal.authority);
    if (!deployment.ok) return deployment.code && deployment.code !== 'credential_scope_denied'
        ? { kind: 'refused', refusalCode: deployment.code } : refuseRootRelay('deployment_preparation');
    // A signed Account root proves credential provenance, not a higher
    // invocation authority than this authenticated request's lowering ceiling.
    const { kind: _kind, ...machineAdmission } = admission;
    return { kind: 'admitted', principal, authorization, machineAdmission, authenticationEvidence: current.authenticationEvidence,
        ...(collectorAdmission ? { sessionCollectorSource: collectorAdmission.source } : {}) };
}

/** Child phases retain the Home-issued root, never the submitting daemon's Account. */
async function readHandoffContinuation(request: FastifyRequest, actionId: string,
    body: ReturnType<typeof ExternalActionExecutionAuthorizationRequestV1Schema.parse>) {
    const continuation = body.handoffContinuation;
    if (!continuation || request.externalActionExecutionAuthorized !== true
        || request.externalActionEffectActionId !== 'session.handoff'
        || !(isOriginalAccountHandoffAction(actionId) && actionId !== 'session.handoff' || actionId === 'session.spawn_new')
        || body.sessionActionOrigin || body.sessionActionSource || body.installationProof) return null;
    const token = request.headers[EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER];
    if (typeof token !== 'string' || token !== continuation.authorization.token) return null;
    const root = await auth.verifyExternalActionExecutionAuthorization(token);
    if (!root || !sameManagedInput(root, continuation.authorization.binding)
        || root.actionId !== 'session.handoff' || !root.handoffAdmission || root.handoffContinuation || root.handoffPreflight
        || root.accountId !== request.userId || root.requestId !== body.envelope.requestId
        || body.envelope.target?.kind !== 'machine' || body.envelope.target.machineId !== body.machineId
        || ![root.handoffAdmission.sourceMachineId, root.handoffAdmission.targetMachineId].includes(body.machineId)) return null;
    const handoff = root.handoffAdmission;
    if (continuation.holdTarget && (actionId !== SESSION_HANDOFF_PREPARE_TARGET_ACTION_ID_V1
        || body.machineId !== handoff.targetMachineId)) return null;
    const admission = body.envelope.handoffAdmission;
    if (!admission || admission.sessionId !== handoff.sessionId || admission.sourceMachineId !== handoff.sourceMachineId
        || admission.targetMachineId !== handoff.targetMachineId) return null;
    if (body.envelope.v === 1) {
        const privatePrepare = SessionRequesterHandoffBootstrapRpcRequestV1Schema.safeParse(body.envelope.input);
        const input = privatePrepare.success ? privatePrepare.data.input : body.envelope.input;
        if (typeof input !== 'object' || input === null || Array.isArray(input)
            || (actionId === 'session.spawn_new'
                ? !('type' in input) || input.type !== 'resume-session' || !('sessionId' in input)
                    || input.sessionId !== handoff.sessionId || body.machineId !== handoff.targetMachineId
                : !('handoffId' in input) || input.handoffId !== continuation.handoffId)
            || ('sessionId' in input && input.sessionId !== handoff.sessionId)
            || ('sourceMachineId' in input && input.sourceMachineId !== handoff.sourceMachineId)
            || ('targetMachineId' in input && input.targetMachineId !== handoff.targetMachineId)) return null;
    }
    if (actionId === 'session.spawn_new' && body.machineId !== handoff.targetMachineId) return null;
    const peer = await readAdmittedExternalActionHandoffMachineInTx(db, root, body.machineId);
    if (!peer) return null;
    // A presented TARGET capture preflight carries Home's admission of this TARGET, decided once when Home
    // issued it. The native leaf consumes that same value; nothing here re-derives it.
    let workspaceTargetAdmission: ExternalActionHandoffWorkspaceTargetAdmissionV1 | undefined;
    if (continuation.targetCapturePreflight) {
        const presented = continuation.targetCapturePreflight;
        const capture = await auth.verifyExternalActionExecutionAuthorization(presented.token);
        const preflight = capture?.handoffPreflight;
        workspaceTargetAdmission = preflight?.workspaceTargetAdmission;
        if (!capture || !preflight || !workspaceTargetAdmission || !sameManagedInput(capture, presented.binding)
            || capture.handoffContinuation || capture.actionId !== 'session.handoff'
            || preflight.rootRequestId !== root.requestId || preflight.rootRequestEnvelopeDigest !== root.requestEnvelopeDigest
            || capture.accountId !== root.accountId
            || capture.machineId !== handoff.targetMachineId || capture.installationId !== handoff.targetInstallationId
            || body.machineId !== handoff.targetMachineId
            || workspaceTargetAdmission.machineAdmission.custodianAccountId !== peer.custodianAccountId) return null;
    }
    const child = { ...root, machineId: body.machineId, actionId, target: body.envelope.target,
        custodianAccountId: peer.custodianAccountId, admittedMachineRole: peer.role, admittedMachineTeamIds: peer.admittedTeamIds,
        installationId: body.machineId === handoff.sourceMachineId ? handoff.sourceInstallationId : handoff.targetInstallationId,
        requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(body.envelope),
        handoffContinuation: { rootRequestId: root.requestId, rootRequestEnvelopeDigest: root.requestEnvelopeDigest,
            handoffId: continuation.handoffId, ...(continuation.holdTarget ? { holdTarget: true as const } : {}),
            ...(workspaceTargetAdmission ? { workspaceTargetAdmission } : {}) } };
    // The original signed admission owns this phase; retain its requester and
    // selected installation without refreshing credential or Machine policy.
    const principal = await verifyCurrentExternalActionPrincipalInTx(db, child);
    if (!principal) return null;
    return { binding: child, principal, originalAuthorization: continuation.authorization };
}

/** The original publisher can inspect only its admitted peers before accepting transfer custody. */
async function readHandoffPreflight(request: FastifyRequest, actionId: string,
    body: ReturnType<typeof ExternalActionExecutionAuthorizationRequestV1Schema.parse>) {
    const preflight = body.handoffPreflight;
    const token = request.headers[EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER];
    if (!preflight || request.externalActionExecutionAuthorized !== true || actionId !== 'session.handoff'
        || request.externalActionEffectActionId !== actionId || typeof token !== 'string' || token !== preflight.authorization.token) return null;
    const root = await auth.verifyExternalActionExecutionAuthorization(token);
    const handoff = root?.handoffAdmission;
    if (!root || !handoff || !sameManagedInput(root, preflight.authorization.binding) || root.accountId !== request.userId
        || root.actionId !== actionId || root.handoffContinuation || root.handoffPreflight
        || root.machineId !== handoff.sourceMachineId || root.installationId !== handoff.sourceInstallationId
        || !sameManagedInput(body.envelope.handoffAdmission, { sessionId: handoff.sessionId,
            sourceMachineId: handoff.sourceMachineId, targetMachineId: handoff.targetMachineId })
        || body.envelope.requestId !== root.requestId || body.envelope.target?.kind !== 'machine'
        || body.envelope.target.machineId !== body.machineId
        || ![handoff.sourceMachineId, handoff.targetMachineId].includes(body.machineId)) return null;
    if (body.envelope.v === 1) {
        const input = body.envelope.input;
        const phase = input && typeof input === 'object' && !Array.isArray(input)
            && (Reflect.get(input, 'kind') === 'requester_session_handoff_preflight_bootstrap_v1'
                || Reflect.get(input, 'kind') === 'requester_session_handoff_workspace_capture_v1') ? Reflect.get(input, 'input') : input;
        if (!phase || typeof phase !== 'object' || Array.isArray(phase)
            || Reflect.get(phase, 'sessionId') !== handoff.sessionId
            || Reflect.get(phase, 'sourceMachineId') !== handoff.sourceMachineId
            || Reflect.get(phase, 'targetMachineId') !== handoff.targetMachineId) return null;
    }
    const peer = await readAdmittedExternalActionHandoffMachineInTx(db, root, body.machineId);
    if (!peer) return null;
    const child = { ...root, machineId: body.machineId, actionId, target: body.envelope.target,
        custodianAccountId: peer.custodianAccountId, admittedMachineRole: peer.role, admittedMachineTeamIds: peer.admittedTeamIds,
        installationId: body.machineId === handoff.sourceMachineId ? handoff.sourceInstallationId : handoff.targetInstallationId,
        requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(body.envelope),
        handoffPreflight: { rootRequestId: root.requestId, rootRequestEnvelopeDigest: root.requestEnvelopeDigest } };
    const principal = await verifyCurrentExternalActionPrincipalInTx(db, child);
    return principal ? { binding: child, principal, originalAuthorization: preflight.authorization } : null;
}


/** Both admitted hosts consume the same retained child recipe; Home never opens sealed input. */
function requireManagedCreationChild(row: StoredManagedMachine, actionId: string,
    body: ReturnType<typeof ExternalActionExecutionAuthorizationRequestV1Schema.parse>, parent: Readonly<{
        accountId: string; custodianAccountId: string; requestId: string; requestEnvelopeDigest: string; actionId?: string;
    }>, enrollmentPolicy?: ManagedCreationEnrollmentPolicy): boolean {
    const acquisition = readManagedAdmissionState(row.admittedInput);
    const policyChild = isManagedEnrollmentPolicyChildActionIdV1(actionId);
    const creationSetup = policyChild ? undefined : readManagedCreationSetup(row);
    // The wire address carries only the admitted preset; the recipe stays with its keyholder.
    // The setup revision is an optional part of that address, so a caller that omits it still names this creation.
    const creationPreset = creationSetup?.preset;
    const matchesCreationSources = (sources: unknown) => creationPreset !== undefined
        && [creationPreset, { ...creationPreset, setupRevision: undefined }].some(preset =>
            sameManagedInput(sources, projectManagedMachineSetupCreationSourcesV1({ preset, setup: {} })));
    const administrator = actionId === MACHINE_ADMIN_ACCESS_SET_ACTION_ID_V1;
    const isolation = actionId === MACHINE_AGENT_ISOLATION_PREVIEW_ACTION_ID_V1 || actionId === MACHINE_AGENT_ISOLATION_SET_ACTION_ID_V1;
    const setupAction = actionId === MACHINE_SETUP_APPLY_ACTION_ID_V1 || actionId === SESSION_SPAWN_MACHINE_SETUP_CHILDREN_V1.plan.action;
    // The Run a person pressed for in their App and the Home kept: its computer starts exactly that one, for as long as it is owed.
    const ownRunStart = !parent.actionId && actionId === WORKFLOW_RUN_START_ACTION_ID_V1;
    const keptRun = ownRunStart && acquisition.homeCreation?.pending ? readHeldRunStart(acquisition.homeCreation.agentStart) : undefined;
    const digest = policyChild ? parent.requestEnvelopeDigest
        : setupAction || ownRunStart ? creationSetup?.requestEnvelopeDigest : acquisition.continuation?.requestEnvelopeDigest;
    if (row.custodianAccountId !== parent.custodianAccountId || readManagedEnrollmentAccountId(row) !== parent.accountId
        || row.enrolledMachineId !== body.machineId || !hasBoundManagedLifecycle(row) || row.desired === 'delete'
        || digest !== parent.requestEnvelopeDigest
        || (actionId === SESSION_SPAWN_NEW_ACTION_ID_V1 || actionId === WORKFLOW_RUN_START_ACTION_ID_V1) && creationSetup?.state !== undefined
            && !['succeeded', 'skipped'].includes(creationSetup.state)
        || setupAction && !creationSetup?.runnable) throw new ManagedMachineError('request_conflict');
    if (ownRunStart) {
        const start = keptRun && bindManagedRunStartV1(keptRun, { homeId: row.homeId, managedId: row.id, machineId: body.machineId });
        if (!start || body.envelope.v !== 1 || body.envelope.requestId !== parent.requestId || !sameManagedInput(body.envelope.input, start.input)
            || body.envelope.target?.kind !== 'machine' || !sameManagedInput(body.envelope.target.project, start.project))
            throw new ManagedMachineError('request_conflict');
    }
    if (parent.actionId === WORKFLOW_RUN_START_ACTION_ID_V1) {
        const original = acquisition.continuation?.workflowRoot;
        if (!original || original.binding.accountId !== parent.accountId || original.binding.requestId !== parent.requestId) {
            throw new ManagedMachineError('request_conflict');
        }
        if (actionId === WORKFLOW_RUN_START_ACTION_ID_V1) {
            const signedProject = original.binding.target.kind === 'machine' ? original.binding.target.project : undefined;
            const authored = original.envelope.v === 1 ? original.envelope.workflowPreparation?.project
                : signedProject;
            const guest = body.envelope.target?.kind === 'machine' ? body.envelope.target.project : undefined;
            const expected = projectManagedWorkflowGuestProjectV1(authored, row.homeId, body.machineId);
            if (!guest || !signedProject || !sameManagedInput(guest, expected)) {
                throw new ManagedMachineError('request_conflict');
            }
        }
    }
    if ((administrator || isolation) && body.envelope.requestId !== parent.requestId) throw new ManagedMachineError('request_conflict');
    if (administrator && enrollmentPolicy?.kind !== 'sealed') {
        const enrollmentIdentity = enrollmentPolicy?.enrollmentIdentity ?? projectManagedMachine(row).enrollmentIdentity;
        if (!enrollmentPolicy && !resolveManagedMachineEnrollmentAdminAccessV1(enrollmentIdentity)) throw new ManagedMachineError('request_conflict');
        if (body.envelope.v === 1) {
            const input = MachineAdminAccessSetInputV1Schema.safeParse(body.envelope.input);
            if (!input.success || !matchesManagedMachineEnrollmentAdminAccessV1({ homeId: row.homeId, machineId: body.machineId,
                enrollmentIdentity }, input.data)) throw new ManagedMachineError('request_conflict');
        }
    }
    if (isolation && enrollmentPolicy?.kind !== 'sealed') {
        const enrollmentIdentity = enrollmentPolicy?.enrollmentIdentity ?? projectManagedMachine(row).enrollmentIdentity;
        if (!enrollmentPolicy && !resolveManagedMachineEnrollmentAgentIsolationV1(enrollmentIdentity)) throw new ManagedMachineError('request_conflict');
        if (body.envelope.v === 1) {
            const input = (actionId === MACHINE_AGENT_ISOLATION_PREVIEW_ACTION_ID_V1 ? MachineAgentIsolationPreviewInputV1Schema : MachineAgentIsolationSetInputV1Schema).safeParse(body.envelope.input);
            if (!input.success || !matchesManagedMachineEnrollmentAgentIsolationV1({ homeId: row.homeId, machineId: body.machineId,
                enrollmentIdentity }, input.data)) throw new ManagedMachineError('request_conflict');
        }
    }
    if (actionId === SESSION_SPAWN_NEW_ACTION_ID_V1) {
        let admission: ReturnType<typeof readExternalActionSessionSpawnAdmission>;
        try { admission = readExternalActionSessionSpawnAdmission(body.envelope, {
            serverId: row.homeId, target: body.envelope.target }); }
        catch { return false; }
        if (!admission || admission.executionTarget?.machineId !== body.machineId
            || admission.executionTarget.serverId !== row.homeId) return false;
    }
    if (actionId === SESSION_SPAWN_MACHINE_SETUP_CHILDREN_V1.plan.action && body.envelope.v === 1) {
        const input = MachineSetupPlanInputV1Schema.safeParse(body.envelope.input);
        const readsCurrent = input.success && input.data.sources === undefined && input.data.mode === undefined;
        const readsCreationEffects = input.success && input.data.mode === 'effects' && input.data.sources !== undefined
            && matchesCreationSources(input.data.sources);
        if (!input.success || input.data.homeId !== row.homeId || input.data.machineId !== row.enrolledMachineId
            || !readsCurrent && !readsCreationEffects) throw new ManagedMachineError('request_conflict');
    }
    if (actionId === MACHINE_SETUP_APPLY_ACTION_ID_V1 && body.envelope.v === 1) {
        const input = MachineSetupApplyInputV1Schema.safeParse(body.envelope.input);
        const target = input.success && input.data.targets.length === 1 ? input.data.targets[0] : undefined;
        if (!input.success || input.data.homeId !== row.homeId || input.data.machineId !== row.enrolledMachineId
            || !target || target.homeId !== row.homeId || target.machineId !== row.enrolledMachineId
            || !matchesCreationSources(target.sources)) throw new ManagedMachineError('request_conflict');
    }
    return true;
}

/** The admitted host may originate only its retained creation's actual guest. */
async function readManagedGuestContinuation(
    request: FastifyRequest,
    actionId: string,
    body: ReturnType<typeof ExternalActionExecutionAuthorizationRequestV1Schema.parse>,
    originalPrincipal?: ExternalActionServerPrincipalV1 | null,
): Promise<Readonly<{
    principal: ExternalActionServerPrincipalV1;
    admission?: ManagedCreationChildAdmission;
    managedContinuation: NonNullable<ExternalActionExecutionAuthorizationBindingV1['managedContinuation']>;
    sessionActionSource?: ExternalActionExecutionAuthorizationBindingV1['sessionActionSource'];
}> | null> {
    if (!body.managedContinuation || !MANAGED_MACHINE_CREATION_CHILD_ACTION_IDS_V1.some(id => id === actionId)) return null;
    // SOURCE authors this envelope, and the guest reads the claim as its policy
    // surface. Only an Account's own root may carry it; no creation child does.
    if (body.envelope.pluginInvocation) return null;
    const isolationCreation = actionId === 'machines.agentIsolation.preview' || actionId === 'machines.agentIsolation.set';
    if (request.externalActionExecutionAuthorized !== true) {
        // The request principal owns Account/terminal provenance. The retained
        // marker scopes initialization; it never grants authority or child consent.
        const portablePresentUser = isNonMachinePresentUserSignIn(request);
        // A computer its Home created has no controller, so its own sign-in finishes that creation.
        const ownCreation = isMachineCliSignIn(request) && request.authMachineId === body.machineId;
        const ownCreationSetup = ownCreation
            && (actionId === MACHINE_SETUP_APPLY_ACTION_ID_V1 || actionId === SESSION_SPAWN_MACHINE_SETUP_CHILDREN_V1.plan.action
                || actionId === WORKFLOW_RUN_START_ACTION_ID_V1);
        if ((!isolationCreation && !portablePresentUser && !ownCreationSetup) || !originalPrincipal || !('authentication' in originalPrincipal)
            || body.sessionActionOrigin || body.sessionActionSource || body.workflowActionOrigin || body.installationProof
            || body.envelope.target?.kind !== 'machine' || body.envelope.target.machineId !== body.machineId) return null;
        const homeId = await getOrCreateServerIdentityId();
        const account = await db.account.findUnique({ where: { id: originalPrincipal.accountId }, select: { encryptionMode: true } });
        const mode = account ? resolveEffectiveAccountEncryptionModeFromAccountRow(account) : null;
        if (mode?.status !== 'ready' || !isExternalActionRequestVersionAllowedForAccountModeV1({
            accountEncryptionMode: mode.mode, envelopeVersion: body.envelope.v })) return null;
        const retainedParent = await inReadSnapshot(async tx => {
            const retained = await readManagedMachineInTx(tx, { homeId, managedId: body.managedContinuation!.managedId });
            const controller = readManagedController(retained);
            const row = await requireCurrentManagedMachineInTx(tx, { homeId, managedId: retained.id, controller,
                requestId: body.managedContinuation!.creationRequestId,
                expectedIntentRevision: body.managedContinuation!.expectedIntentRevision }, { requestAuthority: 'creation' });
            if (!controller && (portablePresentUser || ownCreationSetup)) {
                const requestEnvelopeDigest = readManagedCreationSetup(row).requestEnvelopeDigest;
                if (!requestEnvelopeDigest) throw new ManagedMachineError('request_conflict');
                if (!requireManagedCreationChild(row, actionId, body, { accountId: originalPrincipal.accountId,
                    custodianAccountId: originalPrincipal.accountId, requestId: body.managedContinuation!.creationRequestId, requestEnvelopeDigest })) return null;
                return { requestEnvelopeDigest };
            }
            if (!isolationCreation || !controller && !ownCreation) throw new ManagedMachineError('permission_denied');
            const enrollmentIdentity = projectManagedMachine(row).enrollmentIdentity
                ?? (controller ? undefined : readPlainPresetEnrollmentIdentity(row));
            if (readManagedEnrollmentAccountId(row) !== originalPrincipal.accountId || row.enrolledMachineId !== body.machineId
                || !hasBoundManagedLifecycle(row) || row.desired === 'delete'
                || !resolveManagedMachineEnrollmentAgentIsolationV1(enrollmentIdentity)) throw new ManagedMachineError('request_conflict');
            if (body.envelope.v === 1) {
                const input = (actionId === 'machines.agentIsolation.preview'
                    ? MachineAgentIsolationPreviewInputV1Schema : MachineAgentIsolationSetInputV1Schema).safeParse(body.envelope.input);
                if (!input.success || !matchesManagedMachineEnrollmentAgentIsolationV1({ homeId, machineId: body.machineId,
                    enrollmentIdentity }, input.data)) throw new ManagedMachineError('request_conflict');
            }
            return { controller, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(body.envelope) };
        });
        if (!retainedParent) return null;
        return { principal: originalPrincipal, managedContinuation: { ...body.managedContinuation,
            ...('controller' in retainedParent && retainedParent.controller ? { controller: retainedParent.controller } : {}),
            acquireRequestEnvelopeDigest: retainedParent.requestEnvelopeDigest } };
    }
    const token = request.headers[EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER];
    if (typeof token !== 'string') return null;
    const root = await auth.verifyExternalActionExecutionAuthorization(token);
    const account = root ? await db.account.findUnique({ where: { id: root.accountId }, select: { encryptionMode: true } }) : null;
    const mode = account ? resolveEffectiveAccountEncryptionModeFromAccountRow(account) : null;
    if (mode?.status !== 'ready' || !isExternalActionRequestVersionAllowedForAccountModeV1({
        accountEncryptionMode: mode.mode, envelopeVersion: body.envelope.v })) return null;
    if (!root || !isManagedCreationContinuationRootV1(root.actionId, actionId)
        || request.externalActionEffectActionId !== root.actionId
        || root.accountId !== request.userId
        || (root.actionId === 'machines.managed.acquire' || root.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1)
            && root.requestId !== body.managedContinuation.creationRequestId
        || root.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1 && actionId === SESSION_SPAWN_NEW_ACTION_ID_V1
            && (body.envelope.requestId !== root.requestId || !body.envelope.managedCreationCodec)
        || body.envelope.target?.kind !== 'machine' || body.envelope.target.machineId !== body.machineId) return null;
    const principal = await verifyCurrentExternalActionPrincipal(root);
    if (!principal) return null;
    // An accepted Session caller's request identity is part of its installed
    // provenance. Its guest start continues that identity, not a rewritten turn.
    if (root.sessionActionOrigin && body.envelope.requestId !== root.requestId) return null;
    const continuation = body.managedContinuation;
    const retainedParent = await inReadSnapshot(async tx => {
        const retained = await readManagedMachineInTx(tx, { homeId: root.serverIdentityId,
            managedId: continuation.managedId });
        const controller = readManagedController(retained);
        // Without one, only the computer's own sign-in continues a Run, and only the one the Home kept for it.
        if (actionId === WORKFLOW_RUN_START_ACTION_ID_V1 && !controller) return null;
        // The sealed request already names who manages the computer; the row below must agree.
        const managedContinuation = body.envelope.managedCreationCodec ? projectManagedCreationContinuationV1(root, continuation)
            : { ...continuation, ...(controller ? { controller } : {}), acquireRequestEnvelopeDigest: root.requestEnvelopeDigest };
        const scope = { accountId: root.accountId, custodianAccountId: root.accountId, machineId: body.machineId,
            serverIdentityId: root.serverIdentityId, actionId, target: body.envelope.target!,
            requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(body.envelope),
            managedContinuation };
        const admitted = await readAdmittedManagedCreationChildInTx(tx, scope);
        return admitted && requireManagedCreationChild(admitted.row, actionId, body, root, admitted.enrollmentPolicy)
            ? { scope, machineAdmission: admitted.machineAdmission } : null;
    });
    if (!retainedParent) return null;
    // The shared projector retains the accepted root grant and can only lower
    // the current principal by this signed invocation's captured ceiling.
    const continuationPrincipal = projectExternalActionBoundPrincipal(root, principal, request.authAuthority);
    if (!continuationPrincipal) return null;
    return { principal: continuationPrincipal,
        admission: { scope: retainedParent.scope, principal: continuationPrincipal, machineAdmission: retainedParent.machineAdmission,
            ...(root.sessionActionSource ? { sessionActionSource: root.sessionActionSource } : {}) },
        ...(root.sessionActionOrigin ? { sessionActionSource: root.sessionActionSource } : {}),
        managedContinuation: retainedParent.scope.managedContinuation };
}

/**
 * Public server Action ingress. It authenticates a PAT or the managed family's
 * ordinary Account caller, validates the
 * finite transport envelope, then delegates placement and all Action semantics
 * to the server's single exact-daemon relay.
 */
export function registerExternalActionRoutes(
    app: Fastify,
    dependencies: RegisterExternalActionRoutesDependencies = {},
): void {
    const dispatch = dependencies.dispatch ?? app.forwardExternalActionToMachine;
    const dispatchedRequests = new WeakSet<FastifyRequest>();

    app.post<{ Params: ExternalActionRouteParams; Body: unknown }>(
        EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HTTP_PATH_TEMPLATE_V1,
        {
            // The containing HTTP owner budgets framing (including the issued
            // root); the inner Action envelope retains its own input boundary.
            bodyLimit: SERVER_HTTP_REQUEST_MAX_BODY_UTF8_BYTES_V1,
            config: {
                allowApiToken: true,
                allowScopedApiToken: true,
                connectionAuthFailureError: "invalid_token",
                rateLimit: resolveApiHotEndpointRateLimit(process.env, "actions"),
            },
            preHandler: app.authenticate,
        },
        async (request, reply) => {
            reply.header("cache-control", "no-store");
            if (request.params.actionId === SESSION_HANDOFF_PREPARE_TARGET_ACTION_ID_V1
                && request.body && typeof request.body === 'object' && 'kind' in request.body
                && (request.body.kind === 'handoff_finite_carrier' || request.body.kind === 'owned_handoff_finite_carrier')) {
                if (request.externalActionExecutionAuthorized || request.sessionRuntimePrincipal
                    || (request.authTokenKind !== 'account' && request.authTokenKind !== 'terminal')) {
                    return sendExternalActionHttpError(reply, 'invalid_token');
                }
                const signed = HandoffFiniteCarrierClaimV1Schema.safeParse(request.body);
                const owned = OwnedHandoffFiniteCarrierClaimV1Schema.safeParse(request.body);
                const accountToken = /^Bearer (\S+)$/iu.exec(request.headers.authorization ?? '')?.[1];
                const prepared = signed.success ? await auth.prepareExternalActionHandoffFiniteCarrier(request.userId, signed.data)
                    : owned.success && accountToken ? await auth.prepareOwnedHandoffFiniteCarrier(request.userId, accountToken, owned.data)
                        : { kind: 'refused' as const };
                if (prepared.kind === 'refused') return sendExternalActionHttpError(reply, 'invalid_token');
                if (prepared.kind === 'unavailable') return reply.code(503).send({ error: 'transport_unavailable', allowServerRelay: prepared.allowServerRelay });
                return reply.code(200).send({ ...prepared.carrier, prepared: prepared.prepared, allowServerRelay: prepared.allowServerRelay });
            }
            const actionId = ExternalActionActionIdV1Schema.safeParse(request.params.actionId);
            const selection = ExternalActionTokenSessionInvocationSelectionV1Schema.safeParse(request.body);
            let mintBody = request.body;
            if (selection.success) {
                const { envelope } = selection.data;
                const target = envelope.target;
                if (!actionId.success || target?.kind !== 'session' || !isApiTokenSessionInputTargetV1(actionId.data, target)
                    || !isExternalActionInvocationTransportFrameV2(envelope.payload.c, 'current')) {
                    return sendExternalActionHttpError(reply, 'invalid_envelope', envelope.requestId);
                }
                const direct = readExternalActionRequestPrincipal(request, actionId.data, { envelope });
                if (!direct || direct === 'present_user_required' || !('credentialId' in direct)
                    || request.externalActionExecutionAuthorized) {
                    return sendExternalActionCredentialScopeRefusal(reply, request, 'credential_action_admission', envelope.requestId, 'mint');
                }
                if (!isExternalActionRequestWithinLimit(envelope)) return sendExternalActionHttpError(reply, 'request_too_large');
                const address = { accountId: direct.accountId, sessionId: target.sessionId };
                // Send and its discovery place on the committed input Machine; the result read needs the live one.
                const machineId = actionId.data !== SESSION_INPUT_RESULT_GET_ACTION_ID_V1
                    ? await resolveCommittedExternalActionInputMachine(address)
                    : await app.resolveCurrentSessionMachine?.(address);
                if (!machineId) return sendExternalActionHttpError(reply, 'target_unavailable', envelope.requestId);
                mintBody = { v: 1, machineId, envelope };
            }
            const body = externalActionExecutionAuthorizationRequestSchemaForActionV1(request.params.actionId).safeParse(mintBody);
            let principal = readExternalActionRequestPrincipal(request, request.params.actionId, body.success ? body.data : undefined);
            if (principal === 'present_user_required') return sendExternalActionHttpError(reply, principal);
            const requestPrincipal = principal;
            const parent = request.externalActionExecutionAuthorizationBinding;
            // The authenticator has verified the installed signer's finite Usage purpose against this exact body.
            const usageCollectorParent = actionId.success && actionId.data === ACTION_INVOKE_ACTION_ID_V1
                && request.externalActionExecutionAuthorized === true && request.externalActionEffectActionId === actionId.data
                && parent && !('authentication' in parent)
                && isUsageAppCallsReadParentActionIdV1(parent.actionId) && body.success && body.data.envelope.v === 2 && body.data.envelope.telemetryCollectorCodec
                ? parent : undefined;
            if (usageCollectorParent && principal) {
                principal = projectExternalActionBoundPrincipal(usageCollectorParent, principal);
            }
            let continuation: Awaited<ReturnType<typeof readManagedGuestContinuation>> = null;
            let handoffContinuation: Awaited<ReturnType<typeof readHandoffContinuation>> = null;
            let handoffPreflight: Awaited<ReturnType<typeof readHandoffPreflight>> = null;
            let nativeCredentialSpawnChild: ExternalActionExecutionAuthorizationBindingV1['nativeCredentialSpawnChild'];
            if (actionId.success && body.success && body.data.nativeCredentialSpawnChild) {
                const packet = body.data.nativeCredentialSpawnChild;
                const proof = await verifyExternalActionMachineRpcExecution(packet.externalActionExecution, {
                    method: packet.method, requestId: packet.requestId, params: packet.params,
                    originalActionEnvelope: packet.originalActionEnvelope,
                    nativeCredentialSpawnChildIssuance: true,
                    resolveCurrentSessionMachine: app.resolveCurrentSessionMachine,
                });
                const scoped = proof?.nativeCredentialSpawnChildAdmission;
                const original = packet.externalActionExecution.authorization.binding;
                let projection: ReturnType<typeof readExternalActionManagedRecoveryAdmission>;
                try { projection = readExternalActionManagedRecoveryAdmission(actionId.data, body.data.envelope); }
                catch { return sendExternalActionHttpError(reply, 'invalid_envelope', body.data.envelope.requestId); }
                if (!principal || actionId.data !== 'machines.managed.credentials.install' || !proof || !scoped
                    || original.accountId !== principal.accountId || scoped.machineId !== body.data.machineId
                    || packet.method !== `${body.data.machineId}:${actionId.data}`
                    || packet.requestId !== body.data.envelope.requestId
                    || projection?.actionId !== actionId.data
                    || !sameManagedInput(projection, packet.externalActionExecution.managedAdmission)
                    || !sameManagedInput(packet.params, body.data.envelope.v === 1
                        ? body.data.envelope.input : body.data.envelope.payload.c)
                    || ('authentication' in original
                        ? !('authentication' in principal) || !sameManagedInput(original.authentication, principal.authentication)
                        : !('credentialId' in principal) || original.credentialId !== principal.credentialId)) {
                    return sendExternalActionCredentialScopeRefusal(reply, request, 'custody_purpose',
                        body.data.envelope.requestId, 'mint');
                }
                nativeCredentialSpawnChild = { requestId: original.requestId, requestEnvelopeDigest: original.requestEnvelopeDigest };
            }
            if (actionId.success && body.success && body.data.handoffPreflight) {
                handoffPreflight = await readHandoffPreflight(request, actionId.data, body.data);
                const verified = handoffPreflight?.principal;
                const binding = handoffPreflight?.binding;
                principal = verified && binding ? projectExternalActionBoundPrincipal(binding, verified) : null;
            }
            if (actionId.success && body.success && body.data.handoffContinuation) {
                handoffContinuation = await readHandoffContinuation(request, actionId.data, body.data);
                const verified = handoffContinuation?.principal;
                const binding = handoffContinuation?.binding;
                principal = verified && binding ? projectExternalActionBoundPrincipal(binding, verified) : null;
            }
            if (actionId.success && body.success && body.data.managedContinuation) {
                try { continuation = await readManagedGuestContinuation(request, actionId.data, body.data, principal); }
                catch (error) {
                    if (!(error instanceof ManagedMachineError)) throw error;
                    return sendExternalActionHttpError(reply, 'target_unavailable', body.data.envelope.requestId);
                }
                principal = continuation?.principal ?? null;
            }
            if (!principal) {
                if (requestPrincipal) return sendExternalActionCredentialScopeRefusal(reply, request, 'principal');
                return sendExternalActionCredentialScopeRefusal(reply, request, 'credential_action_admission',
                    body.success ? body.data.envelope.requestId : undefined, 'mint');
            }
            if (!actionId.success || !body.success) return sendExternalActionHttpError(reply, "invalid_envelope");
            if (!continuation && !handoffContinuation && !handoffPreflight
                && !await isNewDeploymentOrBotWorkEnabled(request, actionId.data, body.data.envelope)) {
                return sendExternalActionHttpError(reply, 'target_unavailable', body.data.envelope.requestId);
            }
            if (!isExternalActionRequestWithinLimit(body.data.envelope)) {
                return sendExternalActionHttpError(reply, "request_too_large");
            }
            const homeId = await getOrCreateServerIdentityId();
            let requesterMode: Readonly<{ accountId: string; mode: 'plain' | 'e2ee' }> | undefined;
            if (selection.success || 'authentication' in principal || actionId.data === 'session.pending.resetStart.set') {
                const account = await db.account.findUnique({ where: { id: principal.accountId }, select: { encryptionMode: true } });
                const mode = account ? resolveEffectiveAccountEncryptionModeFromAccountRow(account) : null;
                if (!account || mode?.status !== 'ready' || !isExternalActionRequestVersionAllowedForAccountModeV1({
                    accountEncryptionMode: mode.mode, envelopeVersion: body.data.envelope.v })) {
                    return sendExternalActionHttpError(reply, 'invalid_envelope', body.data.envelope.requestId);
                }
                requesterMode = { accountId: principal.accountId, mode: mode.mode };
            }
            let admittedSource: AdmittedHttpSessionSource | undefined;
            if (body.data.sessionActionOrigin) {
                const installedPrincipal = await readInstalledSessionRequestPrincipal(app, actionId.data, body.data, principal);
                if (installedPrincipal === 'access_removed') {
                    return sendExternalActionHttpError(reply, 'credential_scope_denied', body.data.envelope.requestId,
                        undefined, undefined, undefined, undefined, {
                            phase: 'session.authorization.mint', errorClass: 'HttpStatusError',
                            errorCode: installedPrincipal, httpStatus: 403,
                        });
                }
                if (!installedPrincipal) return sendExternalActionCredentialScopeRefusal(reply, request,
                    'source_before_principal', body.data.envelope.requestId, 'mint');
                principal = installedPrincipal.principal;
                admittedSource = installedPrincipal.admittedSource;
            }
            let workflowAdmission: WorkflowExternalActionAdmission | undefined;
            if (body.data.workflowActionOrigin) {
                const installedWorkflow = await readInstalledWorkflowRequestPrincipal(actionId.data, body.data, principal);
                if (!installedWorkflow) return sendExternalActionCredentialScopeRefusal(reply, request,
                    'workflow_run_purpose', body.data.envelope.requestId, 'mint');
                principal = installedWorkflow.principal;
                workflowAdmission = installedWorkflow.workflowAdmission;
            }
            const target = body.data.envelope.target ?? {
                kind: "machine" as const,
                machineId: body.data.machineId,
            };
            let pendingResetStartAdmission: ExternalActionExecutionAuthorizationBindingV1['pendingResetStartAdmission'];
            let approvalDecisionAdmission: ExternalActionExecutionAuthorizationBindingV1['approvalDecisionAdmission'];
            let deploymentReadAdmission: ExternalActionExecutionAuthorizationBindingV1['deploymentReadAdmission'];
            let deploymentPreparationAdmission: ExternalActionExecutionAuthorizationBindingV1['deploymentPreparationAdmission'];
            let presetPreparationAdmission: ExternalActionExecutionAuthorizationBindingV1['presetPreparationAdmission'];
            let registryAppUpdateAdmission: ExternalActionExecutionAuthorizationBindingV1['registryAppUpdateAdmission'];
            let projectSessionDefaultsAdmission: ExternalActionExecutionAuthorizationBindingV1['projectSessionDefaultsAdmission'];
            let projectSourceCheckoutId: ExternalActionExecutionAuthorizationBindingV1['projectSourceCheckoutId'];
            let projectSourceSetupRead: ExternalActionExecutionAuthorizationBindingV1['projectSourceSetupRead'];
            let gitHubAppCloneSelection: ExternalActionExecutionAuthorizationBindingV1['gitHubAppCloneSelection'];
            let discussionOperands: ReturnType<typeof projectExternalActionDiscussionEnvelopeOperandsV1>;
            let sessionBatchOperands: ReturnType<typeof projectExternalActionSessionBatchEnvelopeOperandsV1> = {};
            let teamCredentialResourceId: string | undefined;
            let contributedAction: ReturnType<typeof projectExternalActionContributedActionEnvelopeV1>;
            let managedAdmission: ExternalActionExecutionAuthorizationBindingV1['managedAdmission'];
            let deploymentNativeAdmission: ReturnType<typeof projectExternalActionDeploymentNativeEnvelopeAdmissionV1>;
            let deploymentLinkEnvironmentId: string | undefined;
            let deploymentLinkReplacement: ReturnType<typeof projectExternalActionDeploymentLinkEnvelopeReplacementV1>;
            let deploymentMetadataEnvironmentId: string | undefined;
            let deploymentMetadataReceiptId: string | undefined;
            try {
                presetPreparationAdmission = projectExternalActionPresetPreparationEnvelopeAdmissionV1({ actionId: actionId.data, envelope: body.data.envelope });
                deploymentMetadataEnvironmentId = projectExternalActionDeploymentMetadataEnvelopeEnvironmentIdV1({ actionId: actionId.data, envelope: body.data.envelope });
                deploymentMetadataReceiptId = projectExternalActionDeploymentMetadataEnvelopeReceiptIdV1({ actionId: actionId.data, envelope: body.data.envelope });
                deploymentLinkEnvironmentId = projectExternalActionDeploymentLinkEnvelopeEnvironmentIdV1({ actionId: actionId.data, envelope: body.data.envelope });
                deploymentLinkReplacement = projectExternalActionDeploymentLinkEnvelopeReplacementV1({ actionId: actionId.data, envelope: body.data.envelope });
                deploymentNativeAdmission = projectExternalActionDeploymentNativeEnvelopeAdmissionV1({ actionId: actionId.data, envelope: body.data.envelope });
                pendingResetStartAdmission = projectExternalActionPendingResetStartEnvelopeAdmissionV1({
                    actionId: actionId.data, envelope: body.data.envelope, target });
                approvalDecisionAdmission = projectExternalActionApprovalDecisionEnvelopeAdmissionV1({
                    actionId: actionId.data, envelope: body.data.envelope });
                deploymentReadAdmission = projectExternalActionDeploymentReadEnvelopeAdmissionV1({
                    actionId: actionId.data, envelope: body.data.envelope });
                deploymentPreparationAdmission = projectExternalActionDeploymentPreparationEnvelopeAdmissionV1({
                    actionId: actionId.data, envelope: body.data.envelope });
                registryAppUpdateAdmission = projectExternalActionRegistryAppUpdateEnvelopeAdmissionV1({
                    actionId: actionId.data, envelope: body.data.envelope });
                projectSessionDefaultsAdmission = projectExternalActionProjectSessionDefaultsEnvelopeAdmissionV1({
                    actionId: actionId.data, envelope: body.data.envelope });
                projectSourceSetupRead = readExternalActionProjectSourceSetupEnvelopeV1({ actionId: actionId.data, envelope: body.data.envelope });
                projectSourceCheckoutId = projectExternalActionProjectSourceCheckoutEnvelopeIdV1({
                    actionId: actionId.data, envelope: body.data.envelope });
                gitHubAppCloneSelection = projectExternalActionGitHubAppCloneEnvelopeSelectionV1({
                    actionId: actionId.data, envelope: body.data.envelope });
                discussionOperands = projectExternalActionDiscussionEnvelopeOperandsV1({
                    actionId: actionId.data, envelope: body.data.envelope });
                sessionBatchOperands = projectExternalActionSessionBatchEnvelopeOperandsV1({
                    actionId: actionId.data, envelope: body.data.envelope });
                teamCredentialResourceId = projectExternalActionTeamQuotaEnvelopeResourceIdV1({
                    actionId: actionId.data, envelope: body.data.envelope });
                contributedAction = projectExternalActionContributedActionEnvelopeV1({
                    actionId: actionId.data, envelope: body.data.envelope });
                managedAdmission = readExternalActionManagedControlAdmission(actionId.data, body.data.envelope)
                    ?? readExternalActionManagedRecoveryAdmission(actionId.data, body.data.envelope);
            } catch (error) {
                // The admission projection that refused (e.g. a schema parse) names itself; never a bare relabel.
                return sendExternalActionHttpError(reply, 'invalid_envelope', body.data.envelope.requestId,
                    undefined, undefined, undefined, undefined,
                    projectActionFailureCauseV1(error, 'external_action.envelope_admission'));
            }
            if (managedAdmission?.actionId === 'machines.managed.bootstrap.retry' && managedAdmission.input.signInAgain
                && (requestPrincipal !== principal || body.data.sessionActionOrigin || body.data.sessionActionSource || body.data.workflowActionOrigin
                    || !await admitsManagedSignInAgain(request, principal.accountId, managedAdmission.input.managedId))) {
                return sendExternalActionHttpError(reply, 'present_user_required', body.data.envelope.requestId);
            }
            let handoffAdmission: ExternalActionExecutionAuthorizationBindingV1['handoffAdmission'];
            if (body.data.envelope.handoffAdmission) {
                if (!isOriginalAccountHandoffAction(actionId.data) && !(actionId.data === 'session.spawn_new' && handoffContinuation)) {
                    return sendExternalActionHttpError(reply, 'invalid_envelope');
                }
                try {
                    handoffAdmission = handoffPreflight?.binding.handoffAdmission ?? handoffContinuation?.binding.handoffAdmission
                        ?? await readCurrentExternalActionHandoffBindingInTx(db, { accountId: principal.accountId,
                            admitSessionHandoff: true, handoffAdmission: body.data.envelope.handoffAdmission }) ?? undefined;
                } catch (error) {
                    const failure = parseActionExecuteFailure(error);
                    if (failure?.errorCode !== PQ_ACCOUNT_FOREIGN_MACHINE) throw error;
                    return sendExternalActionHttpError(reply, PQ_ACCOUNT_FOREIGN_MACHINE, body.data.envelope.requestId,
                        undefined, undefined, undefined, undefined, failure.failureCause);
                }
                if (!handoffAdmission || (!handoffContinuation && !handoffPreflight && (actionId.data !== 'session.handoff'
                    || body.data.machineId !== handoffAdmission.sourceMachineId
                    || body.data.sessionActionSource && body.data.sessionActionSource.machineId !== handoffAdmission.sourceMachineId))) {
                    return sendExternalActionCredentialScopeRefusal(reply, request, 'resolved_target',
                        body.data.envelope.requestId, 'mint');
                }
            } else if ('authentication' in principal && isOriginalAccountHandoffAction(actionId.data)) {
                return sendExternalActionHttpError(reply, 'invalid_envelope', body.data.envelope.requestId);
            }
            if (target.kind === "machine" && target.machineId !== body.data.machineId && !body.data.workflowActionOrigin) {
                return sendExternalActionHttpError(reply, "invalid_envelope");
            }
            // Installed Workflow ingress above proved A's publisher provenance. The
            // minted root belongs to B's installation, never to A's private key.
            const receivingMachineId = body.data.workflowActionOrigin && target.kind === 'machine'
                ? target.machineId : body.data.machineId;
            const requesterOperationRead = body.data.envelope.v === 2 && body.data.envelope.requesterOperationRead;
            const telemetryCollectorCodec = body.data.envelope.v === 2 && body.data.envelope.telemetryCollectorCodec;
            const savedHealthRead = deploymentReadAdmission && 'savedHealthWatcher' in deploymentReadAdmission;
            if (telemetryCollectorCodec && (!deploymentReadAdmission || !('telemetryCollector' in deploymentReadAdmission || savedHealthRead)
                || !usageCollectorParent && !('authentication' in principal)
                || !savedHealthRead && (body.data.sessionActionOrigin || body.data.sessionActionSource)
                    && !(body.data.sessionActionOrigin && body.data.sessionActionSource && isSessionDeploymentTelemetryReadAdmissionV1(deploymentReadAdmission))
                || body.data.workflowActionOrigin
                || body.data.envelope.pluginInvocation || body.data.envelope.managedCreationCodec)) {
                return sendExternalActionHttpError(reply, 'invalid_envelope', body.data.envelope.requestId);
            }
            // The binding schema owns the requester operation's exact Action, target and provenance.
            // Only ingress operands outside that binding and alternate handoff mint paths stop here.
            if (requesterOperationRead && (body.data.envelope.pluginInvocation
                || deploymentNativeAdmission || deploymentMetadataEnvironmentId || handoffContinuation || handoffPreflight)) {
                return sendExternalActionHttpError(reply, 'invalid_envelope', body.data.envelope.requestId);
            }
            if (!requesterOperationRead && actionId.data === 'machines.managed.credentials.install'
                && (managedAdmission?.actionId !== 'machines.managed.credentials.install'
                    || !await prepareManagedCredentialDeliveryForAction(app, {
                        actorAccountId: principal.accountId, machineId: receivingMachineId, request: managedAdmission.input,
                        authentication: { env: process.env, authority: principal.authority,
                            authenticationEvidence: request.authTokenAuthenticationEvidence },
                        ...(body.data.sessionActionSource ? { sessionActionSource: body.data.sessionActionSource } : {}),
                        ...('sessionActionOrigin' in principal ? { sessionActionOrigin: principal.sessionActionOrigin } : {}),
                    }))) return sendExternalActionHttpError(reply, 'target_unavailable', body.data.envelope.requestId);
            const readDriveTarget = () => readExternalActionMachineReachTargetV1(actionId.data, body.data.envelope,
                { kind: 'machine', machineId: receivingMachineId });
            const driveCallerMachineId = !continuation && !handoffContinuation && !handoffPreflight && !workflowAdmission
                ? readMachineDriveCallerId(request, 'sessionActionOrigin' in principal ? body.data.sessionActionSource?.machineId : undefined,
                    () => readEndedWorkMachineId(actionId.data, readDriveTarget()))
                : undefined;
            const driveTarget = driveCallerMachineId === undefined ? null
                : readDriveTarget();
            const drivesReceivingMachine = driveTarget?.kind === 'machine' && driveTarget.machineId === receivingMachineId;
            if (driveTarget && !drivesReceivingMachine && driveCallerMachineId !== undefined) {
                const accountId = principal.accountId;
                const denied = await inReadSnapshot(tx => driveTarget.kind === 'session'
                    ? readSessionMachineDriveRefusalInTx(tx, {
                        accountId, sessionId: driveTarget.sessionId, callerMachineId: driveCallerMachineId,
                        resolveCurrentSessionMachine: app.resolveCurrentSessionMachine,
                    })
                    : readMachineDriveRefusalInTx(tx, {
                        callerMachineId: driveCallerMachineId,
                        targetMachineId: driveTarget.kind === 'machine' ? driveTarget.machineId : null,
                    }));
                if (denied) return sendExternalActionJson(reply, 403,
                    projectExternalActionMachineReachDeniedV1(denied.details, body.data.envelope.requestId));
            }
            // Saved Workflow placement lives on Home, so Run Now is decided here, before any approval prompt.
            const runNowAutomationId = driveCallerMachineId === undefined ? undefined
                : projectExternalActionRunNowAutomationIdV1({ actionId: actionId.data, envelope: body.data.envelope });
            if (runNowAutomationId !== undefined && driveCallerMachineId !== undefined) {
                const denied = await inReadSnapshot(tx => readAutomationRunNowMachineReachRefusalInTx(tx, {
                    accountId: principal.accountId, automationId: runNowAutomationId, callerMachineId: driveCallerMachineId,
                }));
                if (denied) return sendExternalActionJson(reply, 403,
                    projectExternalActionMachineReachDeniedV1(denied.details, body.data.envelope.requestId));
            }
            // Review starts, including Session requests, carry only their Review key to the installation.
            const isScopedStartAction = isScopedSessionStartActionIdV1(actionId.data);
            const directMachineRoot = target.kind === 'machine' && target.machineId === receivingMachineId
                && !body.data.workflowActionOrigin && !continuation && !handoffAdmission
                && !handoffContinuation && !handoffPreflight && !nativeCredentialSpawnChild;
            const signIn = 'authentication' in principal ? principal.authentication.kind : undefined;
            // On the computer it was made for, and on no other, a sign-in for work there starts a Session as the person's own does.
            const startSignIn = request.authOtherComputer !== undefined && request.authOtherComputer.machineId === receivingMachineId
                ? 'account' as const : signIn;
            // The route's sign-in admission already matched this Run, its lease and its begun start to this one computer.
            const { enrolledWorkflowRunStep } = body.data;
            if (enrolledWorkflowRunStep && (request.restrictedMachineRunAdmission?.route !== 'started' || !directMachineRoot
                || requesterMode?.mode !== 'e2ee')) {
                return sendExternalActionHttpError(reply, 'invalid_envelope', body.data.envelope.requestId);
            }
            const personRootStart = !enrolledWorkflowRunStep && isScopedStartAction && directMachineRoot
                && (actionId.data === REVIEW_START_ACTION_ID_V1 || !body.data.sessionActionOrigin);
            const freshPersonStart = personRootStart && startSignIn === 'account';
            const workflowDisclosure = body.data.workflowRequesterConfirmation?.requesterDisclosure;
            const requesterStart: Exclude<MachineAdmissionInput['requesterStart'], { kind: 'signed' }> = personRootStart
                && (body.data.envelope.v === 2 || body.data.startsWithoutSignIn) && (startSignIn === 'account' || startSignIn === 'terminal')
                ? { kind: 'session' as const, signIn: startSignIn, ...(body.data.startsWithoutSignIn ? { startsWithoutSignIn: true as const } : {}) }
                : directMachineRoot && !body.data.sessionActionOrigin && actionId.data === WORKFLOW_RUN_START_ACTION_ID_V1
                    && (signIn === 'account' && principal.authority === 'present_user' || signIn !== undefined && isMachineCliSignIn(request))
                    && workflowDisclosure?.effectiveAccessClass === 'full'
                    ? { kind: 'workflow_review' as const, custodianAccountId: workflowDisclosure.custodianAccountId }
                // An Agent's call from inside a Session seals nothing for that computer, so it stays refused.
                : directMachineRoot && !body.data.sessionActionOrigin && signIn !== undefined && requesterMode?.mode === 'e2ee'
                    && isBackgroundRunRequestV1(actionId.data)
                    && (actionId.data !== EXECUTION_RUN_SEND_ACTION_ID_V1
                        || signIn === 'account' && principal.authority === 'present_user' && !body.data.sessionActionSource)
                    ? { kind: 'background_run' as const }
                    : undefined;
            const admission: Awaited<ReturnType<typeof resolveExternalActionExecutionMachineAdmissionInTx>> | null = handoffContinuation
                ? await readAdmittedExternalActionHandoffMachineInTx(db, handoffContinuation.binding)
                : !requesterOperationRead && continuation?.admission ? continuation.admission.machineAdmission
                : handoffPreflight ? await readAdmittedExternalActionHandoffMachineInTx(db, handoffPreflight.binding)
                : !requesterOperationRead && handoffAdmission
                ? await resolveMachineAdmission({ actorAccountId: principal.accountId, machineId: receivingMachineId,
                    ...(drivesReceivingMachine ? { driveCallerMachineId } : {}) })
                : await resolveExternalActionExecutionMachineAdmissionInTx(db, { actorAccountId: principal.accountId,
                    machineId: receivingMachineId, actionId: actionId.data, envelope: body.data.envelope, carrier: 'select',
                    ...(requesterStart ? { requesterStart } : {}),
                    ...(drivesReceivingMachine ? { driveCallerMachineId } : {}),
                    ...(requesterOperationRead ? { requesterOperationRead } : {}),
                    ...(telemetryCollectorCodec ? { telemetryCollectorCodec } : {}),
                    ...(!requesterOperationRead && workflowAdmission ? { workflowAdmission } : {}),
                    ...(body.data.sessionActionSource ? { sessionActionSource: body.data.sessionActionSource } : {}),
                    ...('sessionActionOrigin' in principal ? { sessionActionOrigin: principal.sessionActionOrigin } : {}),
                    authentication: { authenticationAuthority: principal.authority,
                        authenticationEvidence: request.authTokenAuthenticationEvidence } });
            if (!admission || admission.kind !== 'admitted') {
                if (admission?.code === 'machine_reach_denied') return sendExternalActionJson(reply, 403,
                    projectExternalActionMachineReachDeniedV1(admission.details, body.data.envelope.requestId));
                app.log.warn({ event: 'external_action_machine_admission_refused',
                    actionId: actionId.data, reasonCode: admission?.code ?? 'machine_unavailable' });
                const failureCause = admission ? projectExternalActionMachineAdmissionRefusalCause(admission) : undefined;
                if (admission?.code === PQ_ACCOUNT_FOREIGN_MACHINE) return sendExternalActionHttpError(reply,
                    PQ_ACCOUNT_FOREIGN_MACHINE, body.data.envelope.requestId, undefined, undefined, undefined, undefined, failureCause);
                if (admission?.code === 'invalid_envelope') return sendExternalActionHttpError(reply,
                    admission.code, body.data.envelope.requestId, undefined, undefined, undefined, undefined, failureCause);
                if (admission?.requiredRole === 'manage' && !admission.diagnostic) return sendExternalActionHttpError(reply,
                    'credential_scope_denied', body.data.envelope.requestId, undefined, undefined, undefined, undefined,
                    failureCause);
                return sendExternalActionHttpError(reply, 'target_unavailable', body.data.envelope.requestId,
                    undefined, undefined, undefined, admission?.diagnostic, failureCause);
            }
            const selectedInstallation = 'selectedInstallationPublicKey' in admission;
            const { installed, effectiveAccessClass } = await inReadSnapshot(async tx => {
                const installed = await tx.machine.findFirst({
                where: { id: receivingMachineId, accountId: admission.custodianAccountId,
                    installationId: admission.installationId },
                select: {
                    revokedAt: true,
                    replacedByMachineId: true,
                    installationId: true,
                    installationPublicKey: true,
                    accessClass: true,
                    installationXWingPublicKey: true,
                    installationXWingKeySignature: true,
                    installationBinding: true,
                },
                });
                const effectiveAccessClass = admission.requesterStart ? admission.requesterStart.effectiveAccessClass
                    : await resolveEffectiveMachineAccessClassInTx(tx, { machineId: receivingMachineId, actorAccountId: principal.accountId });
                return { installed, effectiveAccessClass };
            });
            // A selected carrier only relays this work; nothing below may read a start's placement from its row.
            const machine = requesterOperationRead || selectedInstallation ? null : installed;
            const installationPublicKey = installed?.installationId && classifyMachineAvailabilityState(installed) === 'available'
                ? installed.installationPublicKey : undefined;
            if (!installationPublicKey) return sendExternalActionHttpError(reply, 'target_unavailable', body.data.envelope.requestId);
            try {
                if (actionId.data === SESSION_SPAWN_NEW_ACTION_ID_V1 && requesterMode?.mode === 'e2ee'
                    && principal.accountId !== admission.custodianAccountId
                    && admission.sessionPresetAcquisition?.admission?.delegated === true) {
                    const refusal = createTeamPresetEncryptedAccountFailure();
                    return sendExternalActionHttpError(reply, refusal.errorCode, body.data.envelope.requestId,
                        undefined, undefined, undefined, undefined, refusal.failureCause);
                }
                if (enrolledWorkflowRunStep && actionId.data !== SESSION_SPAWN_NEW_ACTION_ID_V1) {
                    // The person's own device signed what their start holds. The computer's request adds nothing to it.
                    const { installationBinding } = readStoredEnrolledInstallationBinding(machine?.installationBinding);
                    const armedActionKey = body.data.armedActionKey === undefined ? null
                        : decodeCanonicalBase64UrlFixedLength(body.data.armedActionKey, 32);
                    if (!armedActionKey || !installationBinding || !('delegation' in installationBinding)
                        || !isArmedActionV1(installationBinding.delegation, actionId.data, armedActionKey)) {
                        return sendExternalActionHttpError(reply, 'requester_account_material_unavailable', body.data.envelope.requestId,
                            undefined, undefined, undefined, undefined, { phase: 'execution_authorization', errorClass: 'Error',
                                httpStatus: null, errorCode: 'automation_rearm_required' });
                    }
                }
                const scopedPersonStart = requesterStart?.kind === 'session' && requesterStart.signIn === 'account'
                    && !admission.sessionPresetAcquisition;
                const fullRequesterStart = admission.requesterStart?.placement === 'full';
                // Another person's computer never holds this Account's key, and neither does the person's own Restricted one.
                const withoutAccountKey = principal.accountId !== admission.custodianAccountId || machine?.accessClass === 'restricted';
                // Home decided a person's own start placement once at admission; other starts keep the custody class.
                const restrictedReviewStartCodec = actionId.data === REVIEW_START_ACTION_ID_V1 && scopedPersonStart
                    && requesterMode?.mode === 'e2ee' && principal.accountId !== admission.custodianAccountId;
                const enrolledStepSession = enrolledWorkflowRunStep !== undefined && actionId.data === SESSION_SPAWN_NEW_ACTION_ID_V1;
                const scopedStartCodec = restrictedReviewStartCodec || enrolledStepSession || isScopedStartAction && requesterMode?.mode === 'e2ee'
                    && withoutAccountKey
                    && (scopedPersonStart ? admission.requesterStart?.placement === 'scoped'
                        : readRestrictedTargetForAccountCustody(effectiveAccessClass, machine?.accessClass) === true);
                // An encrypted requester's Workflow brings its Run key, their background Run its lent accounts and its Review's key.
                const sealedRunStart = fullRequesterStart && requesterMode?.mode === 'e2ee';
                const sealsStartKey = scopedStartCodec || sealedRunStart;
                const restrictedSessionSpawnCodec = scopedStartCodec && actionId.data === SESSION_SPAWN_NEW_ACTION_ID_V1;
                if (sealsStartKey && machine && !machine.installationXWingPublicKey) {
                    // Only an updated Happier registers the key this start is sealed to.
                    return sendExternalActionHttpError(reply, 'target_unavailable', body.data.envelope.requestId,
                        undefined, undefined, undefined, undefined,
                        projectExternalActionMachineAdmissionRefusalCause({ kind: 'denied', code: 'daemon_upgrade_required' }));
                }
                const installationKeys = installed && projectMachineInstallationRecipient(installed);
                // Whoever may send this computer work gets the one pair of keys that work is sealed to.
                const installationRecipient = installed?.installationId && installationKeys ? {
                        installationId: installed.installationId,
                        installationPublicKey: Buffer.from(installationPublicKey).toString('base64url'),
                        accessClass: installed.accessClass,
                        ...installationKeys,
                        ...(enrolledWorkflowRunStep ? readStoredEnrolledInstallationBinding(installed.installationBinding) : {}),
                    } : undefined;
                const custodianRecipient = sealsStartKey
                    ? (await inReadSnapshot(tx => readCurrentAccountResourceRecipientsInTx(tx, [admission.custodianAccountId])))
                        .get(admission.custodianAccountId)
                    : undefined;
                // The sender checks the same recipient the same way before it seals anything.
                if (sealsStartKey && (scopedStartCodec && !scopedPersonStart && !enrolledWorkflowRunStep || !installationRecipient
                    || !await verifyRestrictedSpawnSessionRecipientV1({
                        binding: { actionId: actionId.data, accountEncryptionMode: 'e2ee', accountId: principal.accountId,
                            custodianAccountId: admission.custodianAccountId, serverIdentityId: homeId,
                            machineId: receivingMachineId, installationId: installationRecipient.installationId,
                            ...(enrolledWorkflowRunStep ? { enrolledWorkflowRunStep } : {}) },
                        managedId: request.authRestrictedMachine?.managedEnrollment?.managedId,
                        installation: { ...installationRecipient, ...(custodianRecipient ? { custodianRecipient } : {}) } }))) {
                    // Signed, and still refused: the keys this Machine registered are not the ones its owner signed.
                    if (custodianRecipient && (scopedPersonStart || sealedRunStart) && installationRecipient?.installationBinding) {
                        return sendExternalActionHttpError(reply, 'target_unavailable', body.data.envelope.requestId,
                            undefined, undefined, undefined, undefined,
                            projectExternalActionMachineAdmissionRefusalCause({ kind: 'denied', code: 'machine_key_changed' }));
                    }
                    return sendExternalActionHttpError(reply, 'requester_account_material_unavailable', body.data.envelope.requestId);
                }
                const plainScopedMove = requesterMode?.mode === 'plain' && actionId.data === SESSION_SPAWN_NEW_ACTION_ID_V1
                    && freshPersonStart && signIn === 'account' && principal.authority === 'present_user'
                    && principal.accountId !== admission.custodianAccountId && admission.requesterStart?.placement === 'scoped';
                const movesSession = body.data.movesSessionId === undefined ? undefined : restrictedSessionSpawnCodec || plainScopedMove
                    ? await readMovedSession(principal.accountId, body.data.movesSessionId, receivingMachineId, plainScopedMove ? 'plain' : 'e2ee') : null;
                if (movesSession === null) return sendExternalActionHttpError(reply, 'target_unavailable', body.data.envelope.requestId);
                const { authority: _authority, ...provenance } = principal;
                const machineRuntimeDemand = readExternalActionMachineRuntimeDemandV1(actionId.data, body.data.envelope);
                const terminalSession = projectExternalActionTerminalSessionBindingV1({ actionId: actionId.data,
                    envelope: body.data.envelope, accountId: principal.accountId, custodianAccountId: admission.custodianAccountId,
                    authenticationKind: 'authentication' in principal ? principal.authentication.kind : undefined });
                const terminalDatabasePerson = 'authentication' in principal && principal.authentication.kind === 'terminal'
                    && isVerifiedPresentPersonRequest(request)
                    && request.headers[AUTHORITY_CEILING_HEADER_V1] === undefined
                    // Opening a Session lifts the person's own Stop, on whichever computer it runs. A sign-in made for
                    // another person's computer works there for them and is never the person.
                    && (actionId.data === SESSION_OPEN_ACTION_ID_V1 ? isDirectMachineSignIn(request)
                        : deploymentReadAdmission && 'databaseTarget' in deploymentReadAdmission)
                    && readExternalActionBindingAuthority({ authentication: principal.authentication, terminalDatabasePerson: true,
                        sessionActionOrigin: body.data.sessionActionOrigin, sessionActionSource: body.data.sessionActionSource,
                        workflowActionOrigin: body.data.workflowActionOrigin, nativeCredentialSpawnChild }) === 'present_user';
                const mintInput = {
                    serverIdentityId: homeId,
                    ...provenance,
                    machineId: receivingMachineId,
                    ...(requesterOperationRead ? { requesterOperationRead }
                        : 'role' in admission ? { admittedMachineRole: admission.role } : {}),
                    ...('admittedTeamIds' in admission && admission.admittedTeamIds?.length
                        ? { admittedMachineTeamIds: admission.admittedTeamIds } : {}),
                    ...(admission.sessionPresetAcquisition ? { sessionPresetAcquisition: admission.sessionPresetAcquisition } : {}),
                    actionId: actionId.data,
                    ...(machineRuntimeDemand ? { machineRuntimeDemand } : {}),
                    requestId: body.data.envelope.requestId ?? randomUUID(),
                    requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(body.data.envelope),
                    ...(body.data.envelope.idempotencyKey === undefined ? {} : { idempotencyKey: body.data.envelope.idempotencyKey }),
                    ...discussionOperands,
                    ...sessionBatchOperands,
                    ...(teamCredentialResourceId === undefined ? {} : { teamCredentialResourceId }),
                    target,
                    ...(pendingResetStartAdmission ? { pendingResetStartAdmission } : {}),
                    ...(approvalDecisionAdmission ? { approvalDecisionAdmission } : {}),
                    ...(deploymentReadAdmission ? { deploymentReadAdmission } : {}),
                    ...(terminalDatabasePerson ? { terminalDatabasePerson: true as const } : {}),
                    ...(telemetryCollectorCodec ? { telemetryCollectorCodec } : {}),
                    ...(restrictedSessionSpawnCodec ? {
                        restrictedSessionSpawnCodec: true as const,
                        ...(body.data.restrictedSpawnBeforeActionSelection === undefined ? {}
                            : { restrictedSpawnBeforeActionSelection: body.data.restrictedSpawnBeforeActionSelection }),
                    } : {}),
                    ...(movesSession ? { movesSession } : {}),
                    ...(enrolledWorkflowRunStep ? { enrolledWorkflowRunStep } : {}),
                    ...(restrictedReviewStartCodec ? { restrictedReviewStartCodec: true as const } : {}),
                    ...(usageCollectorParent ? { usageCollectorParent: {
                        requestId: usageCollectorParent.requestId, requestEnvelopeDigest: usageCollectorParent.requestEnvelopeDigest,
                    } } : {}),
                    ...(deploymentPreparationAdmission ? { deploymentPreparationAdmission } : {}),
                    ...(presetPreparationAdmission ? { presetPreparationAdmission } : {}),
                    ...(registryAppUpdateAdmission ? { registryAppUpdateAdmission } : {}),
                    ...(projectSessionDefaultsAdmission ? { projectSessionDefaultsAdmission } : {}),
                    ...(projectSourceCheckoutId === undefined ? {} : { projectSourceCheckoutId }),
                    ...(projectSourceSetupRead === undefined ? {} : { projectSourceSetupRead }),
                    ...(gitHubAppCloneSelection === undefined ? {} : { gitHubAppCloneSelection }),
                    ...(terminalSession ? { terminalSession } : {}),
                    ...(managedAdmission ? { managedAdmission } : {}),
                    ...(nativeCredentialSpawnChild ? { nativeCredentialSpawnChild } : {}),
                    ...(handoffAdmission ? { handoffAdmission } : {}),
                    ...(handoffPreflight ? { handoffPreflight: handoffPreflight.binding.handoffPreflight,
                        sessionActionOrigin: handoffPreflight.binding.sessionActionOrigin,
                        sessionActionSource: handoffPreflight.binding.sessionActionSource } : {}),
                    ...(handoffContinuation ? { handoffContinuation: handoffContinuation.binding.handoffContinuation,
                        sessionActionOrigin: handoffContinuation.binding.sessionActionOrigin,
                        sessionActionSource: handoffContinuation.binding.sessionActionSource } : {}),
                    ...(continuation ? { managedContinuation: continuation.managedContinuation,
                        ...(continuation.sessionActionSource ? { sessionActionSource: continuation.sessionActionSource } : {}) } : {}),
                    ...(body.data.sessionActionOrigin ? { sessionActionOrigin: body.data.sessionActionOrigin,
                        sessionActionSource: body.data.sessionActionSource } : {}),
                    ...(body.data.workflowActionOrigin ? { workflowActionOrigin: body.data.workflowActionOrigin } : {}),
                };
                // Keep the actual signed credential discriminant correlated with its binding branch.
                const authorization = handoffContinuation ? await auth.deriveExternalActionHandoffAuthorization(
                    handoffContinuation.originalAuthorization, { machineId: receivingMachineId, actionId: actionId.data,
                        kind: 'continuation',
                        requestEnvelopeDigest: mintInput.requestEnvelopeDigest,
                        handoffId: handoffContinuation.binding.handoffContinuation.handoffId,
                        holdTarget: handoffContinuation.binding.handoffContinuation.holdTarget,
                        workspaceTargetAdmission: handoffContinuation.binding.handoffContinuation.workspaceTargetAdmission })
                    : handoffPreflight ? await auth.deriveExternalActionHandoffAuthorization(handoffPreflight.originalAuthorization,
                        { kind: 'preflight', machineId: receivingMachineId, actionId: actionId.data,
                            requestEnvelopeDigest: mintInput.requestEnvelopeDigest })
                    : await auth.mintExternalActionExecutionAuthorization('authentication' in mintInput
                    ? mintInput.authentication.kind === 'account'
                        ? { ...mintInput, authentication: mintInput.authentication }
                        : { ...mintInput, authentication: mintInput.authentication }
                    : mintInput, { ...(workflowAdmission ? { workflowAdmission } : {}),
                    workflowRequesterConfirmation: body.data.workflowRequesterConfirmation,
                    requestEnvelope: body.data.envelope,
                    ...(continuation?.admission ? { managedCreationAdmission: continuation.admission } : {}),
                    ...('managedCreationRecovery' in admission && admission.managedCreationRecovery === true
                        ? { managedCreationRecovery: true } : {}),
                    managedMachineAdmission: admission,
                    httpMintSelection: { actorAccountId: admission.actorAccountId, machineId: admission.machineId,
                        installationId: admission.installationId, custodianAccountId: admission.custodianAccountId,
                        accessClass: selectedInstallation ? admission.selectedInstallationAccessClass : machine?.accessClass,
                        effectiveAccessClass,
                        admittedSource,
                        ...(fullRequesterStart ? { fullRequesterStart } : {}),
                        // Fresh work can get its own sign-in after the mint checks the verified starting sign-in.
                        ...(freshPersonStart && !body.data.sessionActionOrigin && requestPrincipal === principal
                            && !requesterOperationRead && !workflowAdmission && !admission.sessionPresetAcquisition
                            && request.authSignInId ? { startingSignInId: request.authSignInId } : {}),
                        ...(requesterMode?.accountId === principal.accountId ? { accountMode: requesterMode.mode } : {}) },
                    ...(usageCollectorParent ? { usageCollectorParent } : {}),
                    verifiedPresentAccountCredential: readVerifiedPresentAccountCredential(
                        request, actionId.data, requestPrincipal, principal),
                    callerAuthority: terminalDatabasePerson ? 'present_user' : principal.authority,
                    browserSessionId: body.data.envelope.v === 2 ? body.data.envelope.browserSessionId : undefined,
                    input: projectExternalActionMintInput({
                        actionId: actionId.data, envelope: body.data.envelope,
                        deploymentMetadataReceiptId, deploymentMetadataEnvironmentId,
                        presetPreparationAdmission, deploymentNativeAdmission, managedInput: managedAdmission?.input,
                    }),
                    ...(contributedAction ? { contributedAction } : {}),
                    deploymentNativeAdmission,
                    deploymentReview: body.data.deploymentReview,
                    deploymentLinkEnvironmentId,
                    ...(deploymentLinkReplacement ? { deploymentLinkReplacement } : {}),
                    workspaceSyncAdmission: body.data.envelope.v === 2 ? body.data.envelope.workspaceSyncAdmission : undefined,
                    sessionSpawnInputKind: body.data.envelope.v === 1 ? 'public_api' : 'canonical_admission',
                    resolveCurrentSessionMachine: app.resolveCurrentSessionMachine });
                if (selection.success) {
                    const { binding } = authorization;
                    if (binding.accountId === binding.custodianAccountId) return reply.send({ kind: 'account' });
                    if (binding.accountEncryptionMode !== 'e2ee' || binding.target.kind !== 'session'
                        || !isOriginalSessionInputAccountActionCustody(binding) || binding.installationId !== admission.installationId) {
                        return sendExternalActionHttpError(reply, 'requester_account_material_unavailable', binding.requestId);
                    }
                    const address = { sessionId: binding.target.sessionId, accountId: binding.accountId };
                    const recipient = await inReadSnapshot(async tx => {
                        const openings = await readAccessibleMachineOpeningsInTx(tx, {
                            actorAccountId: address.accountId, machineIds: [binding.machineId],
                            includePresenceTransitions: false, includeManagedWakeAvailability: false, admission,
                        });
                        const opening = openings.get(binding.machineId);
                        const session = await tx.session.findUnique({
                            where: { id: address.sessionId, accountId: address.accountId },
                            select: createSessionDataKeyEnvelopeViewerSelect({ viewerAccountId: address.accountId }),
                        });
                        const accessible = opening?.access.accessState === 'ready' && opening.access.resourceMode === 'e2ee'
                            && opening.machine.installationId === binding.installationId ? opening : null;
                        return {
                            machineMetadata: accessible ? accessible.machine.metadata : null,
                            machineDataEncryptionKey: accessible?.callerDataEncryptionKey
                                ? Buffer.from(accessible.callerDataEncryptionKey).toString('base64') : null,
                            sessionDataEncryptionKey: session ? projectViewerSessionDataKey(session) : null,
                        };
                    });
                    if (!installationRecipient) return sendExternalActionHttpError(reply, 'target_unavailable', binding.requestId);
                    return reply.send(ExternalActionTokenSessionInvocationRecipientV1Schema.parse({
                        kind: 'installation', authorization: { ...authorization, installationRecipient },
                        ...recipient,
                    }));
                }
                const managedFiniteWake = isExternalActionManagedWakeRootV1(authorization.binding)
                    ? await inReadSnapshot(tx => readCurrentManagedFiniteWakeCustodyInTx(tx, { actionOrigin: authorization })) : null;
                if (managedFiniteWake?.requesterAccountRefusal) {
                    // The typed cause lets the caller leave a message at Home, which starts the computer by itself.
                    return sendExternalActionHttpError(reply, managedFiniteWake.requesterAccountRefusal.errorCode, body.data.envelope.requestId,
                        undefined, undefined, undefined, undefined, managedFiniteWake.requesterAccountRefusal.failureCause);
                }
                const readScope = authorization.binding.deploymentReadAdmission;
                const deploymentReadCarrier = readScope && (
                    isRestrictedDeploymentCarrierCodecV1(authorization.binding)
                    || (body.data.envelope.v === 2 && isPlainDeploymentReadInvocationTransportV1(authorization.binding))
                    || ('scopedDeploymentReadCarrier' in admission && admission.scopedDeploymentReadCarrier === true)
                    || (principal.authority === 'present_user' && 'authentication' in principal && principal.authentication.kind === 'account'
                        && isExactDeploymentBuildLogCarrierAdmissionV1(readScope, receivingMachineId)
                        && readScope.installationId === authorization.binding.installationId));
                if (!requesterOperationRead && (telemetryCollectorCodec && (authorization.binding.deploymentTelemetryRead
                    || readScope && 'savedHealthWatcher' in readScope) || deploymentReadCarrier)
                    && (authorization.binding.installationId !== admission.installationId
                        || authorization.binding.custodianAccountId !== admission.custodianAccountId)) {
                    return sendExternalActionHttpError(reply, 'target_unavailable', body.data.envelope.requestId);
                }
                if (sealsStartKey && (authorization.binding.installationId !== installationRecipient?.installationId
                    || authorization.binding.custodianAccountId !== admission.custodianAccountId)) {
                    return sendExternalActionHttpError(reply, 'requester_account_material_unavailable', body.data.envelope.requestId);
                }
                return reply.header("cache-control", "no-store").send({
                    ...authorization,
                    ...(managedFiniteWake ? { managedFiniteWake } : {}),
                    ...(installationRecipient?.installationId === authorization.binding.installationId ? { installationRecipient: { ...installationRecipient,
                        ...(custodianRecipient ? { custodianRecipient: {
                            signedXWingRecipient: custodianRecipient.signedXWingRecipient,
                            recipientEd25519Pk: custodianRecipient.recipientEd25519Pk,
                        } } : {}),
                    } } : {}),
                });
            } catch (error) {
                if (error instanceof ApiTokenOperationError && (error.code === "credential_scope_denied" || error.code === "invalid_token"
                    || error.code === "target_unavailable" || error.code === "source_changed" || error.code === "source_access_denied"
                    || error.code === "invalid_envelope" || error.code === "workflow_requester_confirmation_required"
                    || error.code === "approval_stale")) {
                    const projected = projectExternalActionHttpError(error.code, body.data.envelope.requestId,
                        undefined, undefined, undefined, undefined, error.failureCause);
                    const payload = error.code === 'credential_scope_denied' && error.details !== undefined
                        ? { ...projected.payload, details: error.details } : projected.payload;
                    return sendExternalActionJson(reply, projected.statusCode, payload);
                }
                throw error;
            }
        },
    );

    app.post<{ Params: ExternalActionRouteParams; Body: unknown }>(
        EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_VERIFY_HTTP_PATH_TEMPLATE_V1,
        {
            config: {
                allowApiToken: true,
                connectionAuthFailureError: "invalid_token",
            },
            preHandler: app.authenticate,
        },
        verifyExternalActionExecutionAuthorizationRoute,
    );

    app.post<{
        Params: ExternalActionRouteParams;
        Body: unknown;
    }>(`${EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1}:actionId`, {
        bodyLimit: SERVER_HTTP_REQUEST_MAX_BODY_UTF8_BYTES_V1,
        config: {
            allowApiToken: true,
            allowScopedApiToken: true,
            connectionAuthFailureError: "invalid_token",
            rateLimit: resolveApiHotEndpointRateLimit(process.env, "actions"),
        },
        errorHandler: (error, request, reply) => {
            if (isFastifyBodyLimitError(error)) {
                sendExternalActionHttpError(reply, "request_too_large");
                return;
            }
            if (isFastifyExternalActionBodyParseError(error)) {
                sendExternalActionHttpError(reply, "invalid_envelope");
                return;
            }
            const admission = error instanceof ExternalActionAdmissionUnexpectedError ? error : null;
            const originalError = admission ? admission.cause : error;
            const actionRequestId = readExternalActionRouteRequestId(request.body);
            const requestId = actionRequestId ?? request.id;
            const actionId = ExternalActionActionIdV1Schema.safeParse(request.params.actionId);
            logUnexpectedRequestError(originalError, { module: 'external-action-error', httpRequestId: request.id,
                requestId, ...(actionId.success ? { actionId: actionId.data } : {}),
                phase: admission ? 'managed_admission' : 'action_request' });
            const databaseError = readDatabaseErrorCode(originalError);
            if (databaseError) {
                sendExternalActionHttpError(reply, databaseError, actionRequestId);
                return;
            }
            const committed = admission ? admission.admissionCommitted : dispatchedRequests.has(request) ? null : false;
            sendExternalActionHttpError(reply, projectUnexpectedActionFailureV1(committed, requestId).errorCode, requestId);
        },
        onRequest: async (request, reply) => {
            reply.header("cache-control", "no-store");
            // The canonical preValidation decoder restores framed proofs before
            // proof authentication below. Ordinary bearers retain early admission.
            if (request.headers[EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER] !== undefined
                || request.headers[EXTERNAL_ACTION_HTTP_BODY_HEADER_V1] !== undefined) return;
            await timeWebLatencyPhase('action.http.authenticate', () => app.authenticate(request, reply));
            if (reply.sent) return;
            // These Account roots need their strict body claim. Authenticate
            // before parsing, then finish admission in the existing handler.
            if (request.authTokenKind === 'account' && isPluginProvenanceOnlyActionId(request.params.actionId)) return;
            // Installed Workflow and same-Account Session roots carry proof
            // in the body. Their scope is decided after strict parsing.
            if (request.authTokenLegacy === true && (request.authTokenKind === 'account'
                || isExternalActionWorkflowActionIdV1(request.params.actionId))) return;
            const principal = readExternalActionRequestPrincipal(request, request.params.actionId);
            if (principal === 'present_user_required') return sendExternalActionHttpError(reply, principal);
            if (!principal) {
                // Authentication succeeded. Denying this Action must not retire
                // the otherwise valid Account credential in connected clients.
                return sendExternalActionCredentialScopeRefusal(reply, request, 'credential_action_admission');
            }
        },
        preHandler: async (request, reply) => {
            if (request.headers[EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER] !== undefined) {
                await timeWebLatencyPhase('action.http.proof_authenticate', () => app.authenticate(request, reply));
            }
        },
    }, async (request, reply) => {
        const lifetime = createRequestLifetime(request, reply);
        try {
            // The onRequest admission verified the bearer once and stamped
            // its immutable credential provenance on this request. Do not retain or
            // forward the plaintext bearer beyond that boundary.
            const actionId = ExternalActionActionIdV1Schema.safeParse(request.params.actionId);
            if (!actionId.success) {
                return sendExternalActionHttpError(
                    reply,
                    "invalid_action",
                    readExternalActionProtectedRequestId(request.body),
                );
            }

            const wrapped = ExternalActionExecutionAuthorizationRequestV1Schema.safeParse(request.body);
            const rawEnvelope = wrapped.success ? null : ExternalActionRequestEnvelopeSchema.safeParse(request.body);
            const sendHomeRead = (execution: ActionExecuteResult, requestId: string | undefined) => {
                const response = projectExternalActionResponseEnvelopeV1({ v: 1, actionId: actionId.data, requestId, execution });
                if (!response) throw new Error('Protocol rejected external Home Action response');
                return sendExternalActionResponse(reply, prepareExternalActionResponseEnvelopeV1(response));
            };
            // Authentication already verified the signed price read against its root and original envelope.
            if (request.externalActionExecutionAuthorized && request.externalActionRootActionId === USAGE_PRICE_ACTION_IDS.get
                && request.externalActionEffectActionId === actionId.data && actionId.data === USAGE_PRICE_ACTION_IDS.get
                && rawEnvelope?.success && rawEnvelope.data.v === 1 && request.authAuthority) {
                const envelope = rawEnvelope.data;
                if (!isExternalActionRequestWithinLimit(envelope)) return sendExternalActionHttpError(reply, 'request_too_large');
                const input = getActionSpec(actionId.data).inputSchema.safeParse(envelope.input);
                const read = resolveHomeAccountRead(actionId.data)!;
                const execution = input.success
                    ? await read.execute(input.data, request, { surface: 'api', authority: request.authAuthority, signal: lifetime.signal }, app)
                    : actionInputValidationFailure(input.error);
                return sendHomeRead(execution, envelope.requestId);
            }
            if (request.authTokenLegacy === true && !isExternalActionWorkflowActionIdV1(actionId.data)
                && (!wrapped.success || !wrapped.data.executionAuthorization)) {
                return sendExternalActionCredentialScopeRefusal(reply, request, 'credential_action_admission');
            }
            const requestPrincipal = readExternalActionRequestPrincipal(request, request.params.actionId,
                wrapped.success ? wrapped.data : rawEnvelope?.success ? { envelope: rawEnvelope.data } : undefined);
            if (requestPrincipal === 'present_user_required') return sendExternalActionHttpError(reply, requestPrincipal,
                wrapped.success ? wrapped.data.envelope.requestId : rawEnvelope?.success ? rawEnvelope.data.requestId : undefined);
            let principal = requestPrincipal;
            // Which admission location refuses when no principal remains below.
            let refusal: ExternalActionAuthorizationRefusalPhase = principal ? 'principal' : 'credential_action_admission';
            let continuation: Awaited<ReturnType<typeof readManagedGuestContinuation>> = null;
            let admittedRoot: RootRelayAdmission | null = null;
            let workflowAdmission: WorkflowExternalActionAdmission | undefined;
            if (wrapped.success && wrapped.data.executionAuthorization) {
                const relay = await readAdmittedRootRelay(app, request, actionId.data, wrapped.data);
                if (relay.kind === 'refused') {
                    return relay.authorizationRefusal === undefined
                        ? sendExternalActionHttpError(reply, relay.refusalCode, wrapped.data.envelope.requestId,
                            undefined, undefined, undefined, undefined, relay.failureCause)
                        : sendExternalActionCredentialScopeRefusal(reply, request, relay.authorizationRefusal, wrapped.data.envelope.requestId);
                }
                admittedRoot = relay;
                principal = relay.principal;
            } else if (principal && wrapped.success && wrapped.data.workflowActionOrigin) {
                const installedWorkflow = await readInstalledWorkflowRequestPrincipal(actionId.data, wrapped.data, principal);
                principal = installedWorkflow?.principal ?? null;
                workflowAdmission = installedWorkflow?.workflowAdmission;
            } else if (wrapped.success && wrapped.data.managedContinuation) {
                try { continuation = await readManagedGuestContinuation(request, actionId.data, wrapped.data, principal); }
                catch (error) {
                    if (!(error instanceof ManagedMachineError)) throw error;
                    return sendExternalActionHttpError(reply, 'target_unavailable', wrapped.data.envelope.requestId);
                }
                principal = continuation?.principal ?? null;
            } else if (request.externalActionExecutionAuthorized === true) {
                // A signed effect is not an ordinary originator credential.
                principal = null;
                refusal = 'verification_purpose';
            } else if (principal && wrapped.success && wrapped.data.sessionActionOrigin) {
                const installedPrincipal = await readInstalledSessionRequestPrincipal(app, actionId.data, wrapped.data, principal);
                principal = installedPrincipal === 'access_removed' ? null : installedPrincipal?.principal ?? null;
            }
            if (!principal) return sendExternalActionCredentialScopeRefusal(reply, request, refusal);
            // The Account supplies the receiver separately from the exact Session
            // target and sealed input. Origin and continuation packets keep their own admission.
            let linkedSessionMachineId: string | undefined;
            if (wrapped.success && Object.keys(wrapped.data).length === 3
                && wrapped.data.envelope.target?.kind === 'session'
                && !wrapped.data.envelope.pluginInvocation && !wrapped.data.envelope.handoffAdmission
                && ('grant' in principal || principal.authority === 'present_user' || isMachineCliSignIn(request))) {
                const signedRootAction = SignedRootActionIdSchema.safeParse(actionId.data);
                if (signedRootAction.success
                    && getActionSpec(signedRootAction.data).originalExecution?.sessionReceiver === 'linked_source_machine') {
                    linkedSessionMachineId = wrapped.data.machineId;
                }
            }
            const envelope = wrapped.success && (linkedSessionMachineId || admittedRoot || continuation || wrapped.data.sessionActionOrigin || wrapped.data.workflowActionOrigin)
                ? wrapped.data.envelope
                : rawEnvelope?.success ? rawEnvelope.data : null;
            if (!envelope) {
                return sendExternalActionHttpError(
                    reply,
                    "invalid_envelope",
                    readExternalActionProtectedRequestId(request.body),
                );
            }
            if (envelope.v === 2 && envelope.telemetryCollectorCodec
                && (!admittedRoot || !admittedRoot.authorization.binding.telemetryCollectorCodec
                    || !admittedRoot.authorization.requesterAccountContext)) {
                return sendExternalActionHttpError(reply, 'invalid_envelope', envelope.requestId);
            }
            if (actionId.data === 'workflow.trigger.run_now' && request.headers['idempotency-key'] !== undefined
                && request.headers['idempotency-key'] !== envelope.idempotencyKey) {
                return sendExternalActionHttpError(reply, 'invalid_envelope', envelope.requestId);
            }
            if (!admittedRoot && !continuation && !await isNewDeploymentOrBotWorkEnabled(request, actionId.data, envelope)) {
                return sendExternalActionHttpError(reply, 'target_unavailable', envelope.requestId);
            }
            if (!isExternalActionRequestWithinLimit(envelope)) {
                return sendExternalActionHttpError(reply, "request_too_large");
            }
            if (wrapped.success && wrapped.data.sessionActionOrigin
                && envelope.target?.kind === 'machine' && envelope.target.machineId !== wrapped.data.machineId) {
                return sendExternalActionHttpError(reply, 'invalid_envelope', envelope.requestId);
            }

            if (!admittedRoot && !continuation && !workflowAdmission) {
                const readDriveTarget = () => readExternalActionMachineReachTargetV1(actionId.data, envelope);
                const callerMachineId = readMachineDriveCallerId(request,
                    'sessionActionOrigin' in principal && wrapped.success ? wrapped.data.sessionActionSource?.machineId : undefined,
                    () => readEndedWorkMachineId(actionId.data, readDriveTarget()));
                const driveTarget = callerMachineId === undefined ? null : readDriveTarget();
                if (driveTarget && callerMachineId !== undefined) {
                    const accountId = principal.accountId;
                    const denied = await inReadSnapshot(tx => driveTarget.kind === 'session'
                        ? readSessionMachineDriveRefusalInTx(tx, {
                            accountId, sessionId: driveTarget.sessionId, callerMachineId,
                            resolveCurrentSessionMachine: app.resolveCurrentSessionMachine,
                        })
                        : readMachineDriveRefusalInTx(tx, {
                            callerMachineId, targetMachineId: driveTarget.kind === 'machine' ? driveTarget.machineId : null,
                        }));
                    if (denied) return sendExternalActionJson(reply, 403,
                        projectExternalActionMachineReachDeniedV1(denied.details, envelope.requestId));
                }
            }

            const canUseHomeSession = envelope.v === 1 && !admittedRoot && !continuation && !workflowAdmission
                && !linkedSessionMachineId && !envelope.pluginInvocation && !envelope.handoffAdmission
                && (rawEnvelope?.success || 'sessionActionOrigin' in principal);
            const signedSessionCarrier = 'sessionActionOrigin' in principal && wrapped.success
                && envelope.target?.kind === 'machine' && wrapped.data.sessionActionSource?.machineId === envelope.target.machineId;
            const reportHomeCloudCleanupFailure = (error: unknown) => logUnexpectedRequestError(error, {
                module: 'external-action-error', httpRequestId: request.id,
                requestId: envelope.requestId, actionId: actionId.data, phase: 'action_request',
            });
            const homeCloudFailure = (error: unknown): ActionExecuteResult => {
                if (!isPluginError(error)) throw error;
                return { ok: false, ...normalizeActionExecutorThrownError(error, actionId.data) };
            };
            const open = canUseHomeSession && actionId.data === SESSION_OPEN_ACTION_ID_V1
                && isHeadlessSessionOpenResumeInputV1(envelope.input) ? SessionOpenInputSchema.safeParse(envelope.input) : undefined;
            const send = canUseHomeSession && actionId.data === SESSION_MESSAGE_SEND_ACTION_ID_V1
                ? SessionSendMessagePublicInputSchema.safeParse(envelope.input) : undefined;
            const stop = canUseHomeSession && actionId.data === SESSION_STOP_ACTION_ID_V1
                ? SessionStopInputSchema.safeParse(envelope.input) : undefined;
            const homeInput = open?.success
                ? { input: open.data, operation: { kind: 'open', actionId: SESSION_OPEN_ACTION_ID_V1 } } as const
                : send?.success
                    ? { input: send.data, operation: { kind: 'send', actionId: SESSION_MESSAGE_SEND_ACTION_ID_V1 } } as const
                    : stop?.success
                        ? { input: stop.data, operation: { kind: 'stop', actionId: SESSION_STOP_ACTION_ID_V1 } } as const
                        : undefined;
            if (homeInput && typeof homeInput.input.sessionId === 'string'
                && (!envelope.target || signedSessionCarrier
                    || (envelope.target.kind === 'session' && envelope.target.sessionId === homeInput.input.sessionId))) {
                const requester = captureHomeCloudActionRequester(request, principal, envelope.requestId);
                const retained = await readRetainedHomeCloudAction({
                    sessionId: homeInput.input.sessionId, requester, operation: homeInput.operation,
                });
                if (retained.kind === 'denied') {
                    const { decision } = retained;
                    const code = decision.status === 'unavailable' ? 'session_access_session_not_found'
                        : decision.status === 'authentication_required' ? 'team_authentication_required'
                        : decision.status === 'authentication_unavailable' ? 'team_authentication_unavailable' : decision.status;
                    return sendHomeRead({ ok: false, errorCode: code, error: code,
                        ...(decision.status === 'authentication_required' ? { details: { signInTeamId: decision.signInTeamId } } : {}),
                    }, envelope.requestId);
                }
                if (retained.kind === 'scope-denied') {
                    return sendHomeRead({ ok: false, errorCode: 'unsupported_action',
                        error: `unsupported_action:${homeInput.operation.actionId}`, details: { cause: 'action_scope_restricted' },
                    }, envelope.requestId);
                }
                if (retained.kind === 'unavailable') {
                    return sendHomeRead({ ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' }, envelope.requestId);
                }
                if (retained.kind === 'execute' || retained.kind === 'queue') {
                    const requestedHome = 'serverId' in homeInput.input ? homeInput.input.serverId : undefined;
                    if (requestedHome && requestedHome !== retained.placement.homeId) {
                        return sendHomeRead({ ok: false, errorCode: 'server_target_mismatch', error: 'server_target_mismatch' }, envelope.requestId);
                    }
                    const admission = await admitHeadlessAction({
                        actionId: homeInput.operation.actionId, actionInput: homeInput.input, principal, surface: 'api',
                    });
                    if (!admission.ok) return sendHomeRead({ ok: false,
                        errorCode: admission.errorCode, error: admission.errorCode }, envelope.requestId);
                    const context = { ...admission.context, serverId: retained.placement.homeId,
                        actionRequestId: requester.requestId, signal: lifetime.signal };
                    try {
                        if (retained.kind === 'queue' && send?.success) {
                            dispatchedRequests.add(request);
                            const sent = await executeAdmittedHomeCloudSend({
                                ...retained, input: send.data, context, reportPublicationFailure: reportHomeCloudCleanupFailure,
                            });
                            const queued = SessionInputEnqueueResultV1Schema.safeParse(sent.ok ? sent.result : null);
                            if (queued.success && queued.data.status !== 'rejected') {
                                // The message is saved, so the answer doesn't wait for the vendor; the start outlives this request.
                                const { signal } = new AbortController();
                                void wakeIdleHomeCloudSession({
                                    localId: queued.data.localId, placement: retained.placement, requester: retained.requester, signal,
                                    context: { ...context, signal }, openPublisher: app.openHomeCloudPublisher,
                                    reportCleanupFailure: reportHomeCloudCleanupFailure,
                                }).catch(reportHomeCloudCleanupFailure);
                            }
                            return sendHomeRead(sent, envelope.requestId);
                        }
                        if (retained.kind === 'execute' && stop?.success) {
                            const hold = buildSessionStopHoldV1({
                                rawSession: { id: retained.placement.sessionId },
                                stopIntent: stop.data.stopIntent ?? 'explicit_stop',
                                requestId: requester.requestId, requestedAtMs: Date.now(),
                                actionContext: projectHomeCloudActionContext(requester, context),
                                admittedSessionCaller: requester.sessionActionOrigin?.caller,
                            });
                            if (hold.kind === 'refused') return sendHomeRead({ ok: false,
                                errorCode: hold.reason, error: hold.reason }, envelope.requestId);
                            dispatchedRequests.add(request);
                            const result = await app.stopHomeCloudPublisher({
                                ...retained, signal: lifetime.signal,
                                ...(hold.kind === 'hold' ? { stop: hold.stop } : {}),
                            });
                            return sendHomeRead({ ok: true, result }, envelope.requestId);
                        }
                        if (retained.kind === 'execute' && open?.success) {
                            return sendHomeRead(await reopenAdmittedHomeCloudSession({
                                ...retained, signal: lifetime.signal, context,
                                openPublisher(input) {
                                    dispatchedRequests.add(request);
                                    return app.openHomeCloudPublisher(input);
                                },
                                reportCleanupFailure: reportHomeCloudCleanupFailure,
                            }), envelope.requestId);
                        }
                    } catch (error) {
                        return sendHomeRead(homeCloudFailure(error), envelope.requestId);
                    }
                }
            }

            const start = canUseHomeSession && actionId.data === SESSION_SPAWN_NEW_ACTION_ID_V1
                ? SessionSpawnNewApiInputSchema.safeParse(envelope.input) : undefined;
            if (start?.success && isSessionSpawnNewHomeActionInputV2(start.data)
                && resolveActionExecutionPlacementForInput(getActionSpec(SESSION_SPAWN_NEW_ACTION_ID_V1), start.data, undefined, 'api') === 'account') {
                if (envelope.target && !signedSessionCarrier) {
                    return sendExternalActionHttpError(reply, 'invalid_envelope', envelope.requestId);
                }
                const admission = await admitHeadlessAction({
                    actionId: SESSION_SPAWN_NEW_ACTION_ID_V1, actionInput: start.data, principal, surface: 'api',
                });
                if (!admission.ok) return sendHomeRead({
                    ok: false, errorCode: admission.errorCode, error: admission.errorCode,
                }, envelope.requestId);
                const homeEnv = await readRequestHomeEnv(request);
                const policy = readEncryptionFeatureEnv(homeEnv);
                const modeRejection = admitRequestedSessionEncryptionMode({
                    storagePolicy: policy.storagePolicy,
                    requestedEncryptionMode: 'plain',
                });
                if (modeRejection?.reason === 'encryption-mode-not-allowed') {
                    return sendHomeRead({
                        ok: false, errorCode: modeRejection.code, error: modeRejection.code, effectAttempted: false,
                    }, envelope.requestId);
                }
                if (readDeploymentCredentialCustody() !== 'home') {
                    return sendHomeRead({ ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' }, envelope.requestId);
                }
                const homeId = await getOrCreateServerIdentityId();
                const requester = captureHomeCloudActionRequester(request, principal, envelope.requestId);
                try {
                    const started = await startAdmittedHomeCloudSession({
                        homeId, requester, input: start.data, encryptionPolicy: policy,
                        accountEncryptionMode: admission.encryptionMode, accountSettings: admission.accountSettings, signal: lifetime.signal,
                        context: { ...admission.context, serverId: homeId, actionRequestId: envelope.requestId },
                        openPublisher(input) {
                            dispatchedRequests.add(request);
                            return app.openHomeCloudPublisher(input);
                        },
                        reportCleanupFailure: reportHomeCloudCleanupFailure,
                    });
                    if (started.kind === 'rejected') {
                        const reason = started.rejection.reason;
                        const errorCode = reason === 'encryption-mode-not-allowed' ? started.rejection.code : reason;
                        return sendHomeRead({ ok: false, errorCode, error: errorCode, effectAttempted: false }, envelope.requestId);
                    }
                    return sendHomeRead({ ok: true, result: started.result }, envelope.requestId);
                } catch (error) {
                    return sendHomeRead(homeCloudFailure(error), envelope.requestId);
                }
            }

            if (rawEnvelope?.success && envelope.v === 1 && !envelope.target) {
                const publicAction = PublicActionIdSchema.safeParse(actionId.data);
                const spec = publicAction.success ? getActionSpec(publicAction.data) : undefined;
                const read = publicAction.success ? resolveHomeAccountRead(publicAction.data) : undefined;
                const homeClearInput = spec && !read && isHomeClearInputActionSpecV1(spec);
                const workflowRunCancel = publicAction.success && publicAction.data === WORKFLOW_RUN_CANCEL_ACTION_ID_V1;
                if (publicAction.success && spec && (read?.externalHttp || homeClearInput || workflowRunCancel)) {
                    const input = spec.inputSchema.safeParse(envelope.input);
                    let execution: ActionExecuteResult | null = null;
                    if (!input.success) {
                        execution = actionInputValidationFailure(input.error);
                    } else if (resolveActionExecutionPlacementForInput(spec, input.data, undefined, 'api') === 'account') {
                        // The envelope is untargeted, so a token limited to a Session or Machine is judged on the one the input names.
                        const target = homeClearInput
                            ? resolveExternalActionTargetFromInputV1(publicAction.data, input.data, { surface: 'api' }) : undefined;
                        if ('grant' in principal) {
                            const grantDecision = evaluateApiTokenGrantV1({ grant: principal.grant, actionId: publicAction.data,
                                ...(target ? { target } : {}) });
                            if (!grantDecision.ok) {
                                return sendExternalActionCredentialScopeRefusal(reply, request, 'credential_action_admission',
                                    envelope.requestId, undefined, { admissionStage: 'execution_authorization', grantReason: grantDecision.reason,
                                        ...(grantDecision.reason === 'action_not_granted' ? { actionId: publicAction.data } : {}) });
                            }
                        }
                        const surface = 'grant' in principal ? readExternalActionPatAdmissionSurfaceV1(principal.patSurface) : 'api';
                        const admission = await admitHeadlessAction({ actionId: publicAction.data,
                            actionInput: input.data, principal, surface });
                        execution = !admission.ok
                            ? { ok: false as const, errorCode: admission.errorCode,
                                error: admission.errorCode === 'present_user_required' && request.apiTokenPrincipal
                                    ? API_TOKEN_PRESENT_USER_REFUSAL : admission.errorCode }
                            : read
                                ? await executeHomeAccountRead(read, input.data, request, admission, lifetime.signal, app)
                                : homeClearInput
                                    ? await executeAdmittedHomeDomainAction(app, request, publicAction.data, input.data, {
                                        encryptionMode: admission.encryptionMode, namedToken: admission.namedToken, signal: lifetime.signal,
                                    })
                                    : await executeAdmittedWorkflowRunCancelAction(app, request, input.data);
                    }
                    if (execution) return sendHomeRead(execution, envelope.requestId);
                }
            }
            if (!admittedRoot && actionId.data === 'machines.managed.credentials.install') {
                let native: ReturnType<typeof readExternalActionManagedRecoveryAdmission>;
                try { native = readExternalActionManagedRecoveryAdmission(actionId.data, envelope); }
                catch (error) {
                    if (!(error instanceof ManagedMachineError)) throw error;
                    return sendExternalActionHttpError(reply, 'invalid_envelope', envelope.requestId);
                }
                if (native?.actionId !== actionId.data || envelope.target?.kind !== 'machine'
                    || !await prepareManagedCredentialDeliveryForAction(app, {
                        actorAccountId: principal.accountId, machineId: envelope.target.machineId, request: native.input,
                        authentication: { env: process.env, authority: principal.authority,
                            authenticationEvidence: request.authTokenAuthenticationEvidence },
                        ...(wrapped.success && wrapped.data.sessionActionSource ? { sessionActionSource: wrapped.data.sessionActionSource } : {}),
                        ...('sessionActionOrigin' in principal ? { sessionActionOrigin: principal.sessionActionOrigin } : {}),
                    })) return sendExternalActionHttpError(reply, 'target_unavailable', envelope.requestId);
            }

            dispatchedRequests.add(request);
            // An accepted approval decision is not work owned by its HTTP
            // observer. Closing review must not cancel daemon decision/publication
            // admission. A pressed deploy, rollback or promote likewise keeps going when its
            // page closes or its network changes; its receipt's own Cancel stops it.
            // Other Actions keep cooperative caller cancellation.
            const outlivesObserver = actionId.data === 'approval.request.decide' || isDeploymentRolloutActionIdV1(actionId.data);
            const dispatchRequest = {
                actionId: actionId.data,
                envelope,
                principal,
                verifiedPresentAccountCredential: readVerifiedPresentAccountCredential(
                    request, actionId.data, requestPrincipal, principal),
                ...(linkedSessionMachineId ? { linkedSessionMachineId } : {}),
                ...(workflowAdmission ? { workflowAdmission } : {}),
                ...(continuation ? { managedContinuation: continuation.managedContinuation,
                    ...(continuation.admission ? { managedCreationAdmission: continuation.admission } : {}),
                    ...(continuation.sessionActionSource ? { sessionActionSource: continuation.sessionActionSource } : {}) } : {}),
                ...(wrapped.success && wrapped.data.sessionActionOrigin && !continuation
                    ? { sessionActionSource: wrapped.data.sessionActionSource } : {}),
            };
            const relayEnvelope: Parameters<ExternalActionDaemonDispatcher>[0] = admittedRoot
                ? {
                    ...dispatchRequest,
                    executionAuthorization: admittedRoot.authorization,
                    admittedMachine: admittedRoot.machineAdmission,
                    admittedAuthenticationEvidence: admittedRoot.authenticationEvidence,
                    ...(admittedRoot.sessionCollectorSource ? { sessionCollectorSource: admittedRoot.sessionCollectorSource } : {}),
                    ...(admittedRoot.authorization.binding.sessionActionSource
                        ? { sessionActionSource: admittedRoot.authorization.binding.sessionActionSource } : {}),
                }
                : dispatchRequest;
            const result = await withWebLatencyTrace(envelope.requestId, () => timeWebLatencyPhase('action.http.dispatch',
                () => dispatch(relayEnvelope, outlivesObserver ? {} : { signal: lifetime.signal })));
            if (result.kind === "submitted_unknown") {
                return sendExternalActionSubmittedUnknown(reply, envelope.requestId, result.cause);
            }
            if (result.kind === "placement_error") {
                if (result.code === "credential_scope_denied") return sendExternalActionHttpError(
                    reply, result.code, envelope.requestId, undefined, result.credentialScopeDiagnostic,
                    undefined, undefined, result.failureCause,
                );
                if (envelope.v === 2) {
                    return sendExternalActionHttpError(reply, result.code, envelope.requestId, result.managedAdmission,
                        undefined, undefined, result.machineAvailabilityDiagnostic, result.failureCause);
                }
                const response = projectExternalActionResponseEnvelopeV1({
                    v: 1,
                    actionId: actionId.data,
                    ...(envelope.requestId === undefined
                        ? {}
                        : { requestId: envelope.requestId }),
                    execution: {
                        ok: false,
                        errorCode: result.code,
                        error: projectExternalActionHttpFailureV1({ error: 'invalid_request', code: result.code,
                            ...(result.failureCause === undefined ? {} : { failureCause: result.failureCause }) }).error,
                        ...(result.machineAvailabilityDiagnostic ? { details: result.machineAvailabilityDiagnostic } : {}),
                        ...(result.failureCause === undefined ? {} : { failureCause: result.failureCause }),
                    },
                });
                if (!response) {
                    throw new Error("Protocol rejected external Action placement response");
                }
                return sendExternalActionResponse(
                    reply,
                    prepareExternalActionResponseEnvelopeV1(response),
                );
            }
            if (result.kind === "invalid_request") {
                const projected = projectExternalActionHttpError(
                    result.errorCode,
                    envelope.requestId,
                    undefined,
                    undefined,
                    'phase' in result ? result.phase : undefined,
                    undefined,
                    result.failureCause,
                    'daemon',
                );
                return sendExternalActionJson(reply, projected.statusCode, projected.payload);
            }
            return sendExternalActionResponse(reply, result.prepared);
        } finally {
            lifetime.dispose();
        }
    });
}
