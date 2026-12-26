import { randomUUID } from "node:crypto";
import { ActionExecuteFailureSchema, ClientActionRpcFailureCodeV1Schema, ActionFailureCauseV1Schema, projectActionFailureCauseV1, readActionFailureCauseV1, type ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ExternalActionPreOpenFailureCodeSchema, type ExternalActionPreOpenFailureCode } from '@happier-dev/protocol/actions/externalActionHttpError';
import { RPC_ERROR_CODES } from '@happier-dev/protocol/rpc/errors';
import { ACCOUNT_MODE_DOWNGRADE_UNVERIFIED } from '@happier-dev/protocol/account/encryptionMode';
import { MACHINE_MANAGE_REQUIRED, MACHINE_OWNER_SHARE_REQUIRED, MACHINE_SHARE_SYNC_PENDING, type MachineAdmission, type MachineAvailabilityDiagnosticV1 } from '@happier-dev/protocol/machines/machineAccessV1';

import { EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1, parseExternalActionDaemonDispatchResult, type ExternalActionActionIdV1, type ExternalActionCredentialScopeDiagnosticV1, type ExternalActionDaemonDispatchRequest, type ParsedExternalActionDaemonDispatchResult, type ExternalActionDaemonPlacementV1, type ExternalActionExecutionAuthorizationBindingV1, type ExternalActionExecutionAuthorizationV1, type ExternalActionRequestEnvelope, type ExternalActionServerPrincipalV1, prepareExternalActionResponseEnvelopeV1, isExternalActionRequestVersionAllowedForAccountModeV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { evaluateApiTokenGrantV1, isApiTokenPlacementWithinTargetsV1, type ApiTokenGrantDenialReasonV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { ACTION_SPEC_GET_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1, SESSION_STOP_ACTION_ID_V1, isSessionUsageLimitDaemonControlActionIdV1, SESSION_GOAL_ACTION_IDS_V1 } from '@happier-dev/protocol/actions/actionIds';
import { findActionSpec, getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { ACTION_OPERATION_CANCEL_ACTION_ID_V1, ACTION_OPERATION_GET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/operations/actionIdsV1';
import { supportsMachineOperationProtocolCapabilityV1, supportsMachineSessionInputAdmissionProtocolVersion } from '@happier-dev/protocol/machines/operationProtocolCapabilitiesV1';
import { resolveManagedAcquireReviewV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { type SocketRpcContinuationReturnV1, ACTION_API_SERVER_ORIGIN, SOCKET_RPC_AUTHORIZATION_CONTEXT_KINDS } from '@happier-dev/protocol/socketRpc';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { projectExternalActionPendingResetStartEnvelopeAdmissionV1, projectExternalActionApprovalDecisionEnvelopeAdmissionV1,
    projectExternalActionPresetPreparationEnvelopeAdmissionV1,
    projectExternalActionDeploymentPreparationEnvelopeAdmissionV1, projectExternalActionDeploymentNativeEnvelopeAdmissionV1,
    projectExternalActionDeploymentLinkEnvelopeEnvironmentIdV1, projectExternalActionDeploymentLinkEnvelopeReplacementV1,
    projectExternalActionDeploymentMetadataEnvelopeEnvironmentIdV1, projectExternalActionDeploymentMetadataEnvelopeReceiptIdV1,
    projectExternalActionRegistryAppUpdateEnvelopeAdmissionV1,
    projectExternalActionContributedActionEnvelopeV1, projectExternalActionTeamQuotaEnvelopeResourceIdV1,
    projectExternalActionDeploymentReadEnvelopeAdmissionV1, projectExternalActionDiscussionEnvelopeOperandsV1, projectExternalActionSessionBatchEnvelopeOperandsV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { SOCKET_RPC_EVENTS } from "@happier-dev/protocol/socketRpc";
import type { SocketRpcMachineAdmissionContextV1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { createTeamPresetEncryptedAccountFailure } from '@happier-dev/protocol/sessions/creation/sessionMachineEncryptionAdmission';
import { SessionStopInputSchema } from '@happier-dev/protocol/actions/specs/session/control';
import { projectSessionStopOutcomeV1, type SessionStopResult } from '@happier-dev/protocol/sessions/control/contract';
import { StopSessionResultSchema } from '@happier-dev/protocol/sessionStop';
import type { Server } from "socket.io";

import { classifyMachineAvailabilityState } from "@/app/machines/machineStateGuards";
import { auth, ApiTokenOperationError, type ExternalActionGrantEvaluationContext, type ExternalActionExecutionAuthorizationMintInput } from "@/app/auth/auth";
import { admitManagedAcquire, ExternalActionAdmissionUnexpectedError } from '@/app/machines/managed/managedAcquire';
import { cancelManagedCreation } from '@/app/machines/managed/managedRead';
import { ManagedMachineError } from '@/app/machines/managed/managedRows';
import { verifyCurrentExternalActionPrincipal, hasCurrentExternalActionSessionSource,
    projectExternalActionBoundPrincipal, isOriginalAccountHandoffAction,
    readCurrentExternalActionHandoffBindingInTx,
    resolveExternalActionExecutionMachineAdmissionInTx, readAdmittedFiniteOperationPrincipal,
    projectExternalActionMachineAdmissionRefusalCause,
    projectExternalActionMintInput, type WorkflowExternalActionAdmission } from '@/app/auth/externalActionExecutionAuthorization';
import { readCurrentCommittedSessionInputMachineTargetInTx } from '@/app/session/messages/sessionInputAdmission';
import { isOriginalSessionInputAccountActionCustody } from '@happier-dev/protocol/actions/externalActionBindingAuthority';
import {
    readSessionPublisherAuthorityProjection,
    type createSessionPublisherPresence,
    type CurrentSessionPublisherAuthority,
} from "@/app/presence/sessionPublisherPresence";
import { db } from "@/storage/db";
import { resolveEffectiveAccountEncryptionModeFromAccountRow } from '@/app/encryption/accountEncryptionMode';
import { resolveMachineAdmission, type MachineAdmissionInput } from "@/app/machines/machineAccess";
import { readApiTokenGuestRulesRefusal, readApiTokenGuestStartRefusal } from "./apiTokenGuestStart";
import { ADMITTED_EXTERNAL_ACTION_MACHINE_SELECT, projectAdmittedExternalActionHandoffMachineFromRow,
    projectAdmittedExternalActionMachineFromRow } from '@/app/auth/externalActionHandoffAdmission';
import { decodeMachineStoredContent } from '@/storage/sessionMachineStoredContent';
import type { MachineOperationRequesterContext } from '@/app/machines/machineOperationSupport';
import { getAccountSessionSocketRoom } from "@/app/api/socketRooms";
import { getOrCreateServerIdentityId } from "@/app/serverIdentity/serverIdentity";
import { readExternalActionMachineRuntimeDemandV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { isExternalActionManagedWakeRootV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { prepareManagedFiniteActionWake } from '@/app/machines/managed/managedWake';
import { readManagedGuestActivityPublicationRowInTx } from '@/app/machines/managed/managedGuestActivity';
import { log } from '@/utils/logging/log';
import { isExternalActionManagedResourceAction, readExternalActionManagedAcquireAdmission,
    readExternalActionManagedControlAdmission, readExternalActionManagedRecoveryAdmission } from '@/app/auth/externalActionManagedAdmission';
import { timeWebLatencyPhase } from '@/utils/webLatencyTrace';
import { usesManagedControllerExternalActionCodecV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { areAccountScopedWritesAllowedForFence, readAccountScopedWritesRejectionInTx } from '@/app/encryption/accountScopedWritePolicy';
import { acquireAccountEncryptionTransitionFenceInTx } from '@/app/encryption/accountEncryptionTransition';
import { acquireAccountSessionOwnerMetadataFencesInTx } from '@/app/encryption/accountSessionOwnerMetadataFence';
import { isPlainDeploymentReadInvocationTransportV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { isExternalActionInvocationTransportFrameV2, isExternalActionResponseInRequestFrameV2, usesRecipientSealedExternalActionTransportV2 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { inTx } from '@/storage/inTx';
import { readDatabaseErrorCode } from '@/storage/transactionErrors';
import { ExternalActionSubmittedUnknownCauseV1Schema, type ExternalActionSubmittedUnknownCauseV1 } from '@happier-dev/protocol/actions/externalActionApi';

import { forwardRpcCall, type RpcForwardResult } from "./rpc/forwardRpcCall";
import type { RpcAckResponseEmitter } from "./rpc/_types";
import { readSocketRoomSnapshot } from './socketRoomDiscovery';
import { settleExplicitMachineStop } from '@/app/presence/settleExplicitMachineStop';

/**
 * Reserved to the server's external Action bridge. The corresponding daemon
 * handler is intentionally not callable or registerable by ordinary sockets.
 */
export { EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1 };

/**
 * Internal relay data after public ingress has validated only the bounded
 * Action-id path segment. The daemon remains the canonical owner of Action
 * semantics; this boundary only proves that a response belongs to the
 * requested relay.
 */
export type ExternalActionPlacementErrorCode = ExternalActionPreOpenFailureCode;

export type ExternalActionDaemonDispatchResult =
    | ParsedExternalActionDaemonDispatchResult
    | Readonly<{ kind: "submitted_unknown"; cause: ExternalActionSubmittedUnknownCauseV1 }>
    | Readonly<{ kind: "placement_error"; code: ExternalActionPlacementErrorCode; managedAdmission?: Readonly<{ managedId: string }>;
        credentialScopeDiagnostic?: ExternalActionCredentialScopeDiagnosticV1;
        failureCause?: ActionFailureCauseV1;
        machineAvailabilityDiagnostic?: MachineAvailabilityDiagnosticV1 }>;

type ExternalActionDispatchMachineAdmission = SocketRpcMachineAdmissionContextV1
    & import('@/app/auth/externalActionManagedAdmission').ManagedActionMachineAdmissionFacts
    & Pick<import('@/app/auth/externalActionExecutionAuthorization').ExternalActionExecutionMachineAdmissionFacts, 'requesterStart'>
    & Pick<Extract<MachineAdmission, { kind: 'admitted' }>, 'disconnectedDiagnostic'>;

export type ExternalActionDaemonDispatcher = (
    request: Readonly<{
        actionId: ExternalActionActionIdV1;
        envelope: ExternalActionRequestEnvelope;
        principal: ExternalActionServerPrincipalV1;
        /** The authenticated Home MCP front door selects its own Action policy surface. */
        homeMcp?: true;
        /** Proof of the fresh Account credential at Home's HTTP ingress. */
        verifiedPresentAccountCredential?: true;
        /** The Account front door's receiver hint for a linked Session. */
        linkedSessionMachineId?: string;
        managedContinuation?: ExternalActionExecutionAuthorizationBindingV1['managedContinuation'];
        sessionActionSource?: ExternalActionExecutionAuthorizationBindingV1['sessionActionSource'];
        workflowAdmission?: WorkflowExternalActionAdmission;
        managedCreationAdmission?: import('@/app/auth/externalActionManagedAdmission').ManagedCreationChildAdmission;
    }> & (Readonly<{
        /** The authenticated front door's exact root, with its receiving installation and verified credential evidence. */
        executionAuthorization: ExternalActionExecutionAuthorizationV1;
        admittedMachine: ExternalActionDispatchMachineAdmission;
        sessionCollectorSource?: ExternalActionDaemonDispatchRequest['sessionCollectorSource'];
        admittedAuthenticationEvidence?: readonly import('@happier-dev/protocol/auth/authToken').AuthTokenAuthenticationEvidenceV1[];
    }> | Readonly<{ executionAuthorization?: undefined; admittedMachine?: undefined; admittedAuthenticationEvidence?: undefined;
        sessionCollectorSource?: undefined }>),
    options?: Readonly<{
        signal?: AbortSignal;
        continuation?: Readonly<{
            returnTo: SocketRpcContinuationReturnV1;
            cancellation: NonNullable<Parameters<typeof forwardRpcCall>[0]['cancellation']>;
        }>;
    }>,
) => Promise<ExternalActionDaemonDispatchResult>;

export type ExternalActionForwardRpcCall = typeof forwardRpcCall;

type MachineResolution =
    | "available"
    | "not_owned"
    /** A grant holder's refusal; the admission owner decided its cause may be shown. */
    | Readonly<{ kind: 'not_owned'; failureCause: ActionFailureCauseV1 }>
    | "unavailable"
    | Readonly<{ kind: 'unavailable'; diagnostic: MachineAvailabilityDiagnosticV1 }>
    | "external_action_update_required"
    | "session_input_update_required";

type ResolveMachine = (params: Readonly<{
    accountId: string;
    machineId: string;
    actionId?: ExternalActionActionIdV1;
    handoffAdmission?: ExternalActionRequestEnvelope['handoffAdmission'] | ExternalActionExecutionAuthorizationBindingV1['handoffAdmission'];
    executionBinding?: ExternalActionExecutionAuthorizationBindingV1;
    workflowAdmission?: WorkflowExternalActionAdmission;
    managedCreationAdmission?: import('@/app/auth/externalActionManagedAdmission').ManagedCreationChildAdmission;
    capturedMachineAdmission?: SocketRpcMachineAdmissionContextV1;
    envelope?: ExternalActionRequestEnvelope;
    requesterStart?: Extract<MachineAdmissionInput['requesterStart'], { kind: 'session' }>;
    requiredExternalActionExecutionAuthorization?: true;
    requiredSessionInputAdmissionProtocolVersion?: 2;
    /** Delivery of a root this dispatch already admitted and minted: prove only its exact installation. */
    admittedDelivery?: true;
    /** Retain only the canonical admission produced by this successful resolution. */
    onAdmission?: (admission: ExternalActionDispatchMachineAdmission) => void;
    onRunnerAdmission?: () => void;
} & Partial<MachineOperationRequesterContext>>) => Promise<MachineResolution>;

type ResolveSessionMachine = (params: Readonly<{
    accountId: string;
    sessionId: string;
    admittedWork?: true;
}>) => Promise<string | null>;

const sessionGoalActionIds = new Set<string>(Object.values(SESSION_GOAL_ACTION_IDS_V1));

type MintExecutionAuthorization = (
    binding: ExternalActionExecutionAuthorizationMintInput,
    context?: ExternalActionGrantEvaluationContext,
) => Promise<ExternalActionExecutionAuthorizationV1>;

type SessionPublisherPresenceForExternalAction = Pick<
    ReturnType<typeof createSessionPublisherPresence>,
    "resolveProjectedCurrentPublisher"
> & Partial<Pick<ReturnType<typeof createSessionPublisherPresence>, 'captureExplicitMachineStop' | 'finalizeExplicitMachineStop'>>;

type SocketDataCarrier = Readonly<{ data?: unknown }>;

type DispatchPhase =
    | 'session_publishers'
    | 'publisher_currentness'
    | 'target_currentness'
    | 'pending_reset_admission'
    | 'session_machine_resolution'
    | 'managed_finite_wake'
    | 'machine_resolution'
    | 'execution_authorization'
    | 'account_transport_admission'
    | 'managed_refusal_settlement'
    | 'daemon_cancel'
    | 'daemon_forward';

type PlacementRefusalBranch =
    | 'target_required'
    | 'aborted'
    | 'session_machine_unresolved'
    | 'execution_authorization_invalid'
    | 'managed_machine_not_authorized'
    | 'managed_controller_mismatch'
    | 'principal_not_current'
    | 'managed_credential_scope_denied'
    | 'managed_acquire_unavailable'
    | 'finite_wake_unavailable'
    | 'managed_machine_unavailable_after_admission'
    | 'machine_not_owned'
    | 'machine_unavailable'
    | 'machine_external_action_update_required'
    | 'machine_session_input_update_required'
    | 'credential_scope_denied'
    | 'session_source_stale'
    | 'daemon_forward_not_ok'
    | 'daemon_response_unparsable'
    | 'daemon_authorization_refused'
    | 'phase_exception';

interface DispatchPhaseFailure {
    readonly kind: 'failed';
    readonly phase: DispatchPhase;
    readonly errorClass: 'TypeError' | 'RangeError' | 'SyntaxError' | 'Error' | 'UnknownError';
    readonly message: 'Unexpected phase failure (details redacted)';
    readonly authorizationRefusalCode: ExternalActionPlacementErrorCode | null;
    readonly grantReason: ApiTokenGrantDenialReasonV1 | null;
    readonly databaseErrorCode: ReturnType<typeof readDatabaseErrorCode>;
    readonly failureCause?: ActionFailureCauseV1;
}

type DispatchPhaseResult<T> = Readonly<{ kind: 'ready'; value: T }> | DispatchPhaseFailure;

function emitDispatchPhaseWitness(
    failure: Pick<DispatchPhaseFailure, 'phase' | 'errorClass' | 'message'> | Readonly<{
        phase: 'daemon_envelope_admission' | 'placement_refusal';
        errorClass: 'DaemonAdmissionError' | 'PlacementRefusal';
        message: 'invalid_encrypted_envelope' | 'External Action placement refused';
    }>,
    machineId?: string,
    context: Readonly<{ requestId?: string; refusalBranch: PlacementRefusalBranch | 'daemon_envelope_rejected'; availability?: MachineResolution;
        actionId?: string; relayCode?: string; refusalCode?: ManagedMachineError['code'] | ApiTokenOperationError['code'] }> = {
        refusalBranch: 'phase_exception',
    },
): void {
    try {
        log({ module: 'external-action-dispatch', level: 'warn', phase: failure.phase,
            errorClass: failure.errorClass, message: failure.message,
            refusalBranch: context.refusalBranch,
            ...(context.actionId === undefined ? {} : { actionId: context.actionId }),
            ...(context.relayCode === undefined ? {} : { relayCode: context.relayCode }),
            ...(context.refusalCode === undefined ? {} : { refusalCode: context.refusalCode }),
            ...(context.requestId === undefined ? {} : { requestId: context.requestId }),
            ...(context.availability === undefined ? {} : { availability: context.availability }),
            ...(machineId === undefined ? {} : { machineId }) }, '[external-action-phase]');
    } catch {
        // Diagnostics cannot replace the existing fail-closed public outcome.
    }
}

function recordDispatchPhaseFailure(
    phase: DispatchPhase,
    error: unknown,
    _machineId?: string,
    _requestId?: string,
): DispatchPhaseFailure {
    // Error names, messages, causes and Zod issues can contain Action content,
    // credentials or Account identifiers. Classify builtins without reading them.
    let errorClass: DispatchPhaseFailure['errorClass'] = 'UnknownError';
    let authorizationRefusalCode: DispatchPhaseFailure['authorizationRefusalCode'] = null;
    let grantReason: ApiTokenGrantDenialReasonV1 | null = null;
    let databaseErrorCode: DispatchPhaseFailure['databaseErrorCode'] = null;
    try {
        errorClass = error instanceof TypeError ? 'TypeError'
            : error instanceof RangeError ? 'RangeError'
                : error instanceof SyntaxError ? 'SyntaxError'
                    : error instanceof Error ? 'Error' : 'UnknownError';
        if (error instanceof ApiTokenOperationError) {
            const parsed = ExternalActionPreOpenFailureCodeSchema.safeParse(error.code);
            if (parsed.success) authorizationRefusalCode = parsed.data;
            grantReason = error.grantReason ?? null;
        }
        databaseErrorCode = readDatabaseErrorCode(error);
    } catch {
        // A thrown Proxy or accessor is untrusted too; retain only the phase.
    }
    const cause = phase === 'execution_authorization' ? projectActionFailureCauseV1(error, phase) : undefined;
    const failure: DispatchPhaseFailure = {
        kind: 'failed', phase, errorClass,
        message: 'Unexpected phase failure (details redacted)',
        authorizationRefusalCode,
        grantReason,
        databaseErrorCode,
        ...(cause === undefined ? {} : { failureCause: { ...cause, errorCode: cause.errorCode ?? authorizationRefusalCode } }),
    };
    return failure;
}

async function runDispatchPhase<T>(
    phase: DispatchPhase,
    machineId: string | undefined,
    operation: () => T | Promise<T>,
    requestId?: string,
): Promise<DispatchPhaseResult<T>> {
    try {
        return { kind: 'ready', value: await timeWebLatencyPhase(`dispatch.${phase}`, operation) };
    } catch (error) {
        return recordDispatchPhaseFailure(phase, error, machineId, requestId);
    }
}

function projectDispatchPhaseFailureCode(failure: DispatchPhaseFailure): ExternalActionPlacementErrorCode {
    return failure.authorizationRefusalCode ?? failure.databaseErrorCode ?? (failure.phase === 'execution_authorization'
        ? 'action_not_admitted' : 'target_unavailable');
}

function createPlacementError(input: Readonly<{
    code: ExternalActionPlacementErrorCode;
    refusalBranch: PlacementRefusalBranch;
    requestId: string | undefined;
    machineId?: string;
    actionId?: string;
    relayCode?: string;
    availability?: MachineResolution;
    phaseFailure?: DispatchPhaseFailure;
    failureCause?: ActionFailureCauseV1;
    refusalCode?: ManagedMachineError['code'] | ApiTokenOperationError['code'];
    managedAdmission?: Readonly<{ managedId: string }>;
    credentialScopeDiagnostic?: ExternalActionCredentialScopeDiagnosticV1;
    machineAvailabilityDiagnostic?: MachineAvailabilityDiagnosticV1;
}>): Extract<ExternalActionDaemonDispatchResult, { kind: 'placement_error' }> {
    emitDispatchPhaseWitness(input.phaseFailure ?? {
        phase: 'placement_refusal',
        errorClass: 'PlacementRefusal',
        message: 'External Action placement refused',
    }, input.machineId, {
        refusalBranch: input.refusalBranch,
        ...(input.actionId === undefined ? {} : { actionId: input.actionId }),
        ...(input.relayCode === undefined ? {} : { relayCode: input.relayCode }),
        ...(input.refusalCode === undefined ? {} : { refusalCode: input.refusalCode }),
        ...(input.requestId === undefined ? {} : { requestId: input.requestId }),
        ...(input.availability === undefined ? {} : { availability: input.availability }),
    });
    return {
        kind: 'placement_error',
        code: input.code,
        ...((input.phaseFailure?.failureCause ?? input.failureCause) === undefined ? {}
            : { failureCause: input.phaseFailure?.failureCause ?? input.failureCause }),
        ...(input.managedAdmission === undefined ? {} : { managedAdmission: input.managedAdmission }),
        ...(input.credentialScopeDiagnostic === undefined ? {} : {
            credentialScopeDiagnostic: input.credentialScopeDiagnostic,
        }),
        ...(input.machineAvailabilityDiagnostic === undefined ? {} : {
            machineAvailabilityDiagnostic: input.machineAvailabilityDiagnostic,
        }),
    };
}

function parseDaemonResponse(
    raw: unknown,
    expected: Readonly<{ v: 1 | 2; actionId: ExternalActionActionIdV1; requestId?: string }>,
): ParsedExternalActionDaemonDispatchResult | null {
    const result = parseExternalActionDaemonDispatchResult(raw);
    if (!result) return null;
    if (result.kind === "invalid_request") {
        // A protected pre-open failure is untrusted transport evidence, but it
        // still must belong to this exact opaque request before the relay may
        // return its bounded code. V1 also accepts the retained uncorrelated
        // shape; current daemon refusals echo the original request id.
        return expected.v === 2
            ? result.requestId === expected.requestId ? result : null
            : result.requestId === undefined || result.requestId === expected.requestId ? result : null;
    }
    const response = result.prepared.response;
    if (response.v !== expected.v || response.actionId !== expected.actionId) return null;

    if (expected.requestId === undefined) {
        if (response.requestId !== undefined) return null;
    } else if (response.requestId !== expected.requestId) {
        return null;
    }

    return result;
}

async function resolveMachineFromServer(params: Parameters<ResolveMachine>[0]): Promise<MachineResolution> {
    let machineAdmission: ExternalActionDispatchMachineAdmission | undefined;
    const retainedHandoff = params.executionBinding?.handoffAdmission ? params.executionBinding : undefined;
    // A root already admitted by Home keeps its role. Delivery rechecks the exact current
    // installation and protocol capability from one row without re-admitting its grants.
    const finiteRoot = params.executionBinding && params.actionId === params.executionBinding.actionId
        && params.accountId === params.executionBinding.accountId && params.machineId === params.executionBinding.machineId
        && (params.admittedDelivery || readAdmittedFiniteOperationPrincipal(params.executionBinding)) ? params.executionBinding : undefined;
    const where = { id: params.machineId };
    const dispatchSelect = {
        accountId: true,
        kind: true,
        installationId: true,
        revokedAt: true,
        replacedByMachineId: true,
        operationProtocolCapabilities: true,
        operationProtocolCapabilitiesRevision: true,
        active: true,
    } as const;
    const admittedRow = retainedHandoff || finiteRoot
        ? await db.machine.findUnique({
            where, select: { ...dispatchSelect, ...ADMITTED_EXTERNAL_ACTION_MACHINE_SELECT },
        }).then(decodeMachineStoredContent)
        : undefined;
    const machine = admittedRow === undefined
        ? await db.machine.findUnique({ where, select: dispatchSelect })
        : admittedRow;
    if (!machine) return "not_owned";
    if (machine.kind === 'ephemeral_session_runner') {
        // Restricted Runners retain their incumbent credential/session owner;
        // they never acquire persistent shared-Machine grants.
        if (machine.accountId !== params.accountId) return 'not_owned';
    } else {
        // A handoff's Session/key owner qualifies both exact installations. The
        // unsigned private RPC policy remains custodian-only.
        const handoff = retainedHandoff?.handoffAdmission ?? (params.handoffAdmission && params.actionId
            && (isOriginalAccountHandoffAction(params.actionId) || params.actionId === 'session.spawn_new')
            ? await readCurrentExternalActionHandoffBindingInTx(db, { accountId: params.accountId,
                callerAuthority: params.callerAuthority, sessionActionOrigin: params.sessionActionOrigin,
                handoffAdmission: params.handoffAdmission }) : null);
        if (params.handoffAdmission && (!handoff
            || ![handoff.sourceMachineId, handoff.targetMachineId].includes(params.machineId)
            || machine.installationId !== (params.machineId === handoff.sourceMachineId
                ? handoff.sourceInstallationId : handoff.targetInstallationId))) return 'not_owned';
        // An approval decision keeps the carrier role for its private replay effect.
        const admittedRoot = finiteRoot && !retainedHandoff
            ? projectAdmittedExternalActionMachineFromRow(admittedRow ?? null, finiteRoot, finiteRoot.machineId,
                finiteRoot.installationId, params.capturedMachineAdmission) : null;
        const admission = retainedHandoff
            ? projectAdmittedExternalActionHandoffMachineFromRow(admittedRow ?? null, retainedHandoff, params.machineId,
                params.capturedMachineAdmission)
            : finiteRoot
            ? admittedRoot && { ...admittedRoot, role: params.capturedMachineAdmission?.role ?? finiteRoot.admittedMachineRole ?? admittedRoot.role }
            : handoff
            ? await resolveMachineAdmission({ actorAccountId: params.accountId,
                machineId: params.machineId, requiredRole: 'use',
                callerAuthority: params.callerAuthority, sessionActionOrigin: params.sessionActionOrigin,
                requireOnline: false })
            : params.actionId
                ? await resolveExternalActionExecutionMachineAdmissionInTx(db, {
                    actorAccountId: params.accountId,
                    machineId: params.machineId,
                    actionId: params.actionId,
                    carrier: 'home_relay',
                    retainDisconnectedDiagnostic: true,
                    callerAuthority: params.callerAuthority,
                    sessionActionOrigin: params.sessionActionOrigin,
                    executionBinding: params.executionBinding,
                    workflowAdmission: params.workflowAdmission,
                    managedCreationAdmission: params.managedCreationAdmission,
                    capturedMachineAdmission: params.capturedMachineAdmission,
                    envelope: params.envelope,
                    requesterStart: params.requesterStart,
                    requireOnline: false,
                })
                : await resolveMachineAdmission({ actorAccountId: params.accountId,
                    machineId: params.machineId, callerAuthority: params.callerAuthority,
                    sessionActionOrigin: params.sessionActionOrigin, requireOnline: false, retainDisconnectedDiagnostic: true });
        if (!admission || admission.kind !== 'admitted') {
            if (admission?.diagnostic) return { kind: 'unavailable', diagnostic: admission.diagnostic };
            if (admission?.code === 'machine_unavailable') return 'unavailable';
            const failureCause = admission && projectExternalActionMachineAdmissionRefusalCause(admission);
            return failureCause ? { kind: 'not_owned', failureCause } : 'not_owned';
        }
        if (admission.custodianAccountId !== machine.accountId || admission.installationId !== machine.installationId) return 'unavailable';
        const { kind: _kind, ...context } = admission;
        machineAdmission = context;
    }
    if (classifyMachineAvailabilityState(machine) !== "available") return "unavailable";
    const hasCurrentExternalActionAuthorization = typeof machine.operationProtocolCapabilitiesRevision === "number"
        && machine.operationProtocolCapabilitiesRevision >= 1
        && supportsMachineOperationProtocolCapabilityV1(
            machine.operationProtocolCapabilities,
            "externalActionExecutionAuthorization",
        );
    if (
        params.requiredExternalActionExecutionAuthorization === true
        && !hasCurrentExternalActionAuthorization
    ) {
        // A Machine whose daemon has never published capabilities and is not connected is
        // unreachable, not outdated; a connected daemon without the leaf needs an update.
        return machine.operationProtocolCapabilitiesRevision === null && machine.active !== true
            ? "unavailable" : "external_action_update_required";
    }
    if (params.requiredSessionInputAdmissionProtocolVersion !== undefined && !supportsMachineSessionInputAdmissionProtocolVersion(
        machine.operationProtocolCapabilities,
        params.requiredSessionInputAdmissionProtocolVersion,
    )) return "session_input_update_required";
    if (machineAdmission) params.onAdmission?.(machineAdmission);
    if (machine.kind === 'ephemeral_session_runner') params.onRunnerAdmission?.();
    return "available";
}

async function isAccountActionTransportCiphertextAllowed(
    accountId: string, authorization: ExternalActionExecutionAuthorizationV1, envelope: Extract<ExternalActionRequestEnvelope, { v: 2 }>,
): Promise<boolean> {
    const ciphertext = envelope.payload.c;
    // A limited token has no Account key. Its request has its own key, so the Account's write rule doesn't apply.
    if (envelope.invocationKeys) {
        return 'credentialId' in authorization.binding && isExternalActionInvocationTransportFrameV2(ciphertext, 'current');
    }
    if (isPlainDeploymentReadInvocationTransportV1(authorization.binding)) {
        return authorization.invocationTransportKey?.installationId === authorization.binding.installationId
            && isExternalActionInvocationTransportFrameV2(ciphertext, 'current');
    }
    return await inTx(async tx => {
        const { binding, requesterAccountContext, invocationTransportKey } = authorization;
        const write = { kind: 'external_action_transport', ciphertext } as const;
        if ('credentialId' in binding && invocationTransportKey
            && binding.accountEncryptionMode === 'e2ee' && isOriginalSessionInputAccountActionCustody(binding)) {
            if (requesterAccountContext || invocationTransportKey.installationId !== binding.installationId
                || !isExternalActionInvocationTransportFrameV2(ciphertext, 'current')) return false;
            const fence = await acquireAccountEncryptionTransitionFenceInTx(tx, binding.accountId, 'content');
            return fence.status === 'ready' && fence.account.currentness.encryptionMode === 'e2ee'
                && areAccountScopedWritesAllowedForFence(tx, binding.accountId, fence, [write]);
        }
        const foreignRequester = 'authentication' in binding && binding.accountEncryptionMode === 'e2ee'
            && binding.accountId !== binding.custodianAccountId;
        if (!foreignRequester) return !await readAccountScopedWritesRejectionInTx(tx, accountId, [write]);
        if (accountId !== binding.accountId) {
            await acquireAccountSessionOwnerMetadataFencesInTx(tx, [binding.accountId, accountId], 'content');
        }
        const fence = await acquireAccountEncryptionTransitionFenceInTx(tx, binding.accountId, 'content');
        if (fence.status !== 'ready') return false;
        const { currentness: { encryptionMode: mode } } = fence.account;
        if (mode !== 'e2ee') return false;
        // The validated saved Describe carries the invocation key in its single installation codec.
        if (authorization.providerDescribeCodec || usesRecipientSealedExternalActionTransportV2({
            foreignCustodian: foreignRequester, accountEncryptionMode: mode })) {
            return requesterAccountContext?.installationId === binding.installationId
                && (authorization.providerDescribeCodec || invocationTransportKey?.installationId === binding.installationId)
                && isExternalActionInvocationTransportFrameV2(ciphertext);
        }
        return accountId === binding.accountId
            ? areAccountScopedWritesAllowedForFence(tx, accountId, fence, [write])
            : !await readAccountScopedWritesRejectionInTx(tx, accountId, [write]);
    }, { transactionClass: 'external-action.account-transport-admission' });
}

function readAccountActionTransportOwner(authorization: ExternalActionExecutionAuthorizationV1,
    envelope: ExternalActionRequestEnvelope, runner: boolean): string | null {
    if (envelope.v === 1 || runner) return null;
    const binding = authorization.binding;
    if ('credentialId' in binding && authorization.invocationTransportKey
        && binding.accountEncryptionMode === 'e2ee' && isOriginalSessionInputAccountActionCustody(binding)) return binding.accountId;
    if ((usesManagedControllerExternalActionCodecV1(binding)
            && authorization.requesterAccountContext?.installationId === binding.installationId)
        || (binding.managedContinuation && envelope.managedCreationCodec?.installationId === binding.installationId)) return null;
    return authorization.requesterAccountContext ? binding.accountId : binding.custodianAccountId;
}

function requiresSessionInputAdmissionV2(request: Readonly<{
    actionId: ExternalActionActionIdV1;
    envelope: ExternalActionRequestEnvelope;
}>): boolean {
    if (request.actionId !== "session.message.send") return false;
    // V2 deliberately encrypts the complete Action input, so the Home cannot
    // distinguish a main send from a Run-targeted send without violating that
    // privacy boundary. The protected transport therefore requires the daemon
    // generation that truthfully publishes targeted input admission. Released
    // plaintext V1 retains main-send compatibility and requires v2 only when
    // its visible input carries a recipient.
    if (request.envelope.v === 2) return true;
    const inputSchema = getActionSpec("session.message.send").surfaceBindings?.api?.inputSchema;
    const parsed = inputSchema?.safeParse(request.envelope.input);
    return parsed?.success === true
        && typeof parsed.data === "object"
        && parsed.data !== null
        && "recipient" in parsed.data
        && parsed.data.recipient !== undefined;
}

export const resolveCommittedExternalActionInputMachine: ResolveSessionMachine = async ({ accountId, sessionId, admittedWork }) => {
    const target = await readCurrentCommittedSessionInputMachineTargetInTx(db, sessionId,
        admittedWork ? { admittedWork } : undefined);
    return target?.accountId === accountId ? target.machineId : null;
};

export async function resolveCurrentSessionPublishersFromServer(params: Readonly<{
    io: Server;
    presence?: SessionPublisherPresenceForExternalAction;
    accountId: string;
    sessionIds: readonly string[];
}>): Promise<ReadonlyMap<string, CurrentSessionPublisherAuthority>> {
    const sessionIds = new Set(params.sessionIds);
    if (!params.presence || sessionIds.size === 0) return new Map();
    const presence = params.presence;
    const resolveAuthorities = async (sockets: readonly SocketDataCarrier[]) => {
        type Projection = NonNullable<ReturnType<typeof readSessionPublisherAuthorityProjection>>;
        const bySession = new Map<string, Map<string, Projection>>();
        for (const socket of sockets) {
            const projection = readSessionPublisherAuthorityProjection(socket.data);
            if (!projection || projection.accountId !== params.accountId || !sessionIds.has(projection.sessionId)) continue;
            const key = `${projection.machineId}\0${projection.committedFenceMs}\0${projection.publisherGeneration}`;
            let projections = bySession.get(projection.sessionId);
            if (!projections) {
                projections = new Map();
                bySession.set(projection.sessionId, projections);
            }
            if (!projections.has(key)) projections.set(key, projection);
        }
        const byId = new Map<string, CurrentSessionPublisherAuthority>();
        for (const [sessionId, projections] of bySession) {
            const resolved = await Promise.all([...projections.values()].map(projection => (
                runDispatchPhase('publisher_currentness', undefined, () => (
                    presence.resolveProjectedCurrentPublisher({
                        expectedAccountId: params.accountId,
                        expectedSessionId: sessionId,
                        projection,
                    })
                ))
            )));
            const authorities = new Map<string, CurrentSessionPublisherAuthority>();
            for (const authority of resolved) {
                if (authority.kind === 'ready' && authority.value) {
                    authorities.set(authority.value.machineId, authority.value);
                }
            }
            if (authorities.size === 1) byId.set(sessionId, [...authorities.values()][0]!);
        }
        return byId;
    };
    const rooms = [...sessionIds].map(sessionId => getAccountSessionSocketRoom(params.accountId, sessionId));
    const snapshot = await runDispatchPhase('session_publishers', undefined, () => readSocketRoomSnapshot({
        io: params.io,
        // Session-scoped Runners may be absent from the Account-wide room.
        room: rooms.length === 1 ? rooms[0]! : rooms,
        // A partial census suffices only when it proves every requested publisher.
        acceptPartial: async sockets => (await resolveAuthorities(sockets)).size === sessionIds.size,
    }));
    if (snapshot.kind === 'failed') return new Map();
    // Discovery is an asynchronous transport boundary. Revalidate each positive
    // result after settlement so replacement or revocation cannot survive it.
    return await resolveAuthorities(snapshot.value.sockets);
}

export async function resolveCurrentSessionPublisherFromServer(params: Readonly<{
    io: Server;
    presence?: SessionPublisherPresenceForExternalAction;
    accountId: string;
    sessionId: string;
}>): Promise<CurrentSessionPublisherAuthority | null> {
    return (await resolveCurrentSessionPublishersFromServer({ ...params, sessionIds: [params.sessionId] }))
        .get(params.sessionId) ?? null;
}

/** The existing placement reader projects the same current publisher owner. */
export async function resolveCurrentSessionMachineFromServer(params: Readonly<{
    io: Server;
    presence?: SessionPublisherPresenceForExternalAction;
    accountId: string;
    sessionId: string;
}>): Promise<string | null> {
    return (await resolveCurrentSessionPublisherFromServer(params))?.machineId ?? null;
}

/**
 * The sole server-side relay for an external Action request. The server owns
 * credential provenance and exact daemon placement. For raw V1 targeted
 * Session input, it consumes the ActionSpec-owned recipient projection; for
 * opaque V2 Session input, it conservatively consumes the outer Action id.
 * Both enforce the exact Machine's published admission version before relay.
 * The target daemon remains the owner of all Action semantics and policy.
 */
export function createExternalActionDaemonDispatcher(params: Readonly<{
    io: Server;
    forwardRpc?: ExternalActionForwardRpcCall;
    resolveMachine?: ResolveMachine;
    resolveSessionMachine?: ResolveSessionMachine;
    sessionPublisherPresence?: SessionPublisherPresenceForExternalAction;
    mintExecutionAuthorization?: MintExecutionAuthorization;
    getServerIdentityId?: () => Promise<string>;
}>): ExternalActionDaemonDispatcher {
    const forwardRpc = params.forwardRpc ?? forwardRpcCall;
    const resolveMachine = params.resolveMachine ?? resolveMachineFromServer;
    const resolveSessionMachine = params.resolveSessionMachine ?? (async ({ accountId, sessionId }) => (
        await resolveCurrentSessionMachineFromServer({
            io: params.io,
            presence: params.sessionPublisherPresence,
            accountId,
            sessionId,
        })
    ));
    // Input is admitted to Pending, whose committed target survives a planned
    // publisher replacement. A live socket is authority for runtime effects,
    // not a prerequisite for the Session's existing input custody.
    const resolveSessionInputMachine = params.resolveSessionMachine ?? resolveCommittedExternalActionInputMachine;
    const mintExecutionAuthorization = params.mintExecutionAuthorization
        ?? ((binding, context) => auth.mintExternalActionExecutionAuthorization(binding, context));
    const getServerIdentityId = params.getServerIdentityId ?? getOrCreateServerIdentityId;

    return async (request, options = {}): Promise<ExternalActionDaemonDispatchResult> => {
        const requesterContext = {
            callerAuthority: request.principal.authority,
            ...('sessionActionOrigin' in request.principal ? { sessionActionOrigin: request.principal.sessionActionOrigin } : {}),
        } satisfies MachineOperationRequesterContext;
        const machineRuntimeDemand = readExternalActionMachineRuntimeDemandV1(request.actionId, request.envelope);
        const actionSpec = findActionSpec(request.actionId);
        // The signed relay has admitted the exact Session and Machine. Read its committed placement even when the Runner is stopped.
        const daemonUsageControl = isSessionUsageLimitDaemonControlActionIdV1(request.actionId);
        const admittedSessionControl = request.admittedMachine && (sessionGoalActionIds.has(request.actionId) || daemonUsageControl);
        // Pending reset holds and daemon-owned recovery controls can address a stopped Session.
        // An API token's Send discovery describes Send on the Machine that Send itself would reach.
        const tokenSendDiscovery = request.actionId === ACTION_SPEC_GET_ACTION_ID_V1 && 'grant' in request.principal;
        const resolveTargetSessionMachine = request.actionId === 'session.message.send' || tokenSendDiscovery
            || machineRuntimeDemand === 'required'
            || actionSpec?.originalExecution?.nativePurpose === 'pending_reset_start'
            || daemonUsageControl
            // A read needs no Runner: the Session's Machine answers from what is stored.
            || actionSpec?.sideEffectClass === 'read'
            || admittedSessionControl
            ? resolveSessionInputMachine : resolveSessionMachine;
        const target = request.envelope.target;
        if (!target) {
            return createPlacementError({ code: 'target_required', refusalBranch: 'target_required',
                requestId: request.envelope.requestId });
        }
        if (options.signal?.aborted) {
            return createPlacementError({ code: 'target_unavailable', refusalBranch: 'aborted',
                requestId: request.envelope.requestId,
                ...(target.kind === 'machine' ? { machineId: target.machineId } : {}) });
        }
        // Action membership is decidable before placement. In particular, a
        // stopped Session has no publisher, which must not hide an ungranted
        // Open behind target_unavailable. Operand/target admission and current
        // credential verification remain at the authorization mint below.
        // Already-signed roots retain their original credential Action mapping.
        if (!request.executionAuthorization && 'grant' in request.principal) {
            const admission = evaluateApiTokenGrantV1({ grant: request.principal.grant,
                actionId: request.actionId, contributedActionAdmission: 'pre_open', automationAdmission: 'pre_open' });
            if (!admission.ok && admission.reason === 'action_not_granted') {
                return createPlacementError({ code: 'credential_scope_denied', refusalBranch: 'credential_scope_denied',
                    requestId: request.envelope.requestId, credentialScopeDiagnostic: {
                        admissionStage: 'action_admission', grantReason: admission.reason, actionId: request.actionId,
                    } });
            }
        }
        const pendingReset = await runDispatchPhase('pending_reset_admission',
            target.kind === 'machine' ? target.machineId : undefined, () => (
                projectExternalActionPendingResetStartEnvelopeAdmissionV1({
                    actionId: request.actionId, envelope: request.envelope, target })
            ), request.envelope.requestId);
        if (pendingReset.kind === 'failed') {
            emitDispatchPhaseWitness(pendingReset,
                target.kind === 'machine' ? target.machineId : undefined, {
                    refusalBranch: 'phase_exception',
                    ...(request.envelope.requestId === undefined ? {} : { requestId: request.envelope.requestId }),
                });
            return { kind: 'invalid_request', errorCode: 'invalid_envelope',
                ...(request.envelope.requestId ? { requestId: request.envelope.requestId } : {}) };
        }
        const pendingResetStartAdmission = pendingReset.value;
        if (pendingResetStartAdmission) {
            const account = await db.account.findUnique({ where: { id: request.principal.accountId }, select: { encryptionMode: true } });
            const mode = account ? resolveEffectiveAccountEncryptionModeFromAccountRow(account) : null;
            if (mode?.status !== 'ready' || !isExternalActionRequestVersionAllowedForAccountModeV1({
                accountEncryptionMode: mode.mode, envelopeVersion: request.envelope.v })) {
                return { kind: 'invalid_request', errorCode: 'invalid_encrypted_envelope',
                    ...(request.envelope.requestId ? { requestId: request.envelope.requestId } : {}) };
            }
        }

        let approvalDecisionAdmission: ExternalActionExecutionAuthorizationV1['binding']['approvalDecisionAdmission'];
        let deploymentPreparationAdmission: ExternalActionExecutionAuthorizationV1['binding']['deploymentPreparationAdmission'];
        let presetPreparationAdmission: ExternalActionExecutionAuthorizationV1['binding']['presetPreparationAdmission'];
        let deploymentReadAdmission: ExternalActionExecutionAuthorizationV1['binding']['deploymentReadAdmission'];
        let registryAppUpdateAdmission: ExternalActionExecutionAuthorizationV1['binding']['registryAppUpdateAdmission'];
        let discussionOperands: ReturnType<typeof projectExternalActionDiscussionEnvelopeOperandsV1>;
        let sessionBatchOperands: ReturnType<typeof projectExternalActionSessionBatchEnvelopeOperandsV1> = {};
        let teamCredentialResourceId: string | undefined;
        let contributedAction: ReturnType<typeof projectExternalActionContributedActionEnvelopeV1>;
        let deploymentNativeAdmission: ReturnType<typeof projectExternalActionDeploymentNativeEnvelopeAdmissionV1>;
        let deploymentLinkEnvironmentId: string | undefined;
        let deploymentLinkReplacement: ReturnType<typeof projectExternalActionDeploymentLinkEnvelopeReplacementV1>;
        let deploymentMetadataEnvironmentId: string | undefined;
        let deploymentMetadataReceiptId: string | undefined;
        // Exact relays already prove the mint's envelope. Terminal paging roots
        // bind the terminal across envelopes, so each page still validates operands.
        if (!request.executionAuthorization || request.executionAuthorization.binding.terminalSession) {
            try {
                presetPreparationAdmission = projectExternalActionPresetPreparationEnvelopeAdmissionV1({ actionId: request.actionId, envelope: request.envelope });
                deploymentMetadataEnvironmentId = projectExternalActionDeploymentMetadataEnvelopeEnvironmentIdV1({ actionId: request.actionId, envelope: request.envelope });
                deploymentMetadataReceiptId = projectExternalActionDeploymentMetadataEnvelopeReceiptIdV1({ actionId: request.actionId, envelope: request.envelope });
                deploymentLinkEnvironmentId = projectExternalActionDeploymentLinkEnvelopeEnvironmentIdV1({ actionId: request.actionId, envelope: request.envelope });
                deploymentLinkReplacement = projectExternalActionDeploymentLinkEnvelopeReplacementV1({ actionId: request.actionId, envelope: request.envelope });
                deploymentNativeAdmission = projectExternalActionDeploymentNativeEnvelopeAdmissionV1({ actionId: request.actionId, envelope: request.envelope });
                approvalDecisionAdmission = projectExternalActionApprovalDecisionEnvelopeAdmissionV1({ actionId: request.actionId, envelope: request.envelope });
                deploymentPreparationAdmission = projectExternalActionDeploymentPreparationEnvelopeAdmissionV1({ actionId: request.actionId, envelope: request.envelope });
                deploymentReadAdmission = projectExternalActionDeploymentReadEnvelopeAdmissionV1({ actionId: request.actionId, envelope: request.envelope });
                registryAppUpdateAdmission = projectExternalActionRegistryAppUpdateEnvelopeAdmissionV1({ actionId: request.actionId, envelope: request.envelope });
                discussionOperands = projectExternalActionDiscussionEnvelopeOperandsV1({ actionId: request.actionId, envelope: request.envelope });
                sessionBatchOperands = projectExternalActionSessionBatchEnvelopeOperandsV1({ actionId: request.actionId, envelope: request.envelope });
                teamCredentialResourceId = projectExternalActionTeamQuotaEnvelopeResourceIdV1({ actionId: request.actionId, envelope: request.envelope });
                contributedAction = projectExternalActionContributedActionEnvelopeV1({ actionId: request.actionId, envelope: request.envelope });
            } catch {
                return { kind: 'invalid_request', errorCode: 'invalid_envelope',
                    ...(request.envelope.requestId ? { requestId: request.envelope.requestId } : {}) };
            }
        }
        let machineId: string;
        let sessionId: string | undefined;
        if (target.kind === "machine") {
            machineId = target.machineId;
        } else if (request.linkedSessionMachineId) {
            sessionId = target.sessionId;
            machineId = request.linkedSessionMachineId;
        } else {
            sessionId = target.sessionId;
            const resolved = await runDispatchPhase('session_machine_resolution', undefined, () => (
                resolveTargetSessionMachine({
                    accountId: request.principal.accountId,
                    sessionId: target.sessionId,
                    ...(admittedSessionControl ? { admittedWork: true as const } : {}),
                })
            ), request.envelope.requestId);
            if (resolved.kind === 'failed') {
                return createPlacementError({ code: projectDispatchPhaseFailureCode(resolved), refusalBranch: 'phase_exception',
                    requestId: request.envelope.requestId, phaseFailure: resolved });
            }
            if (!resolved.value) {
                return createPlacementError({ code: 'target_unavailable', refusalBranch: 'session_machine_unresolved',
                    requestId: request.envelope.requestId });
            }
            machineId = resolved.value;
        }

        let executionAuthorization = request.executionAuthorization;
        let capturedMachineAdmission = request.admittedMachine;
        if (capturedMachineAdmission && machineId !== capturedMachineAdmission.machineId) {
            return createPlacementError({ code: 'target_unavailable', refusalBranch: 'session_machine_unresolved',
                requestId: request.envelope.requestId, machineId });
        }
        let managedAdmission: Awaited<ReturnType<typeof admitManagedAcquire>> | undefined;
        let runnerAdmission = false;
        const isCurrentRequest = async (authorization: ExternalActionExecutionAuthorizationV1): Promise<boolean> => {
            if (request.envelope.v !== 2) return true;
            const ownerAccountId = readAccountActionTransportOwner(authorization, request.envelope, runnerAdmission);
            return ownerAccountId === null || await isAccountActionTransportCiphertextAllowed(ownerAccountId, authorization, request.envelope);
        };
        const invalidEncryptedRequest = (): ExternalActionDaemonDispatchResult => ({
            kind: 'invalid_request', errorCode: 'invalid_encrypted_envelope', requestId: request.envelope.requestId,
        });
        const mint = async (): Promise<ExternalActionExecutionAuthorizationV1> => {
            const handoffAdmission = request.envelope.handoffAdmission && isOriginalAccountHandoffAction(request.actionId)
                ? await readCurrentExternalActionHandoffBindingInTx(db, { accountId: request.principal.accountId,
                    handoffAdmission: request.envelope.handoffAdmission, requireSourceOnline: true, ...requesterContext }) : null;
            if (request.envelope.handoffAdmission && !handoffAdmission) throw new Error('handoff_admission_unavailable');
            const managedAdmission = readExternalActionManagedControlAdmission(request.actionId, request.envelope)
                ?? readExternalActionManagedRecoveryAdmission(request.actionId, request.envelope);
            // A managed creation child mints before machine resolution; its Home
            // admission already decided the role, as the mint route carries it.
            const admittedMachineRole = capturedMachineAdmission?.role ?? request.managedCreationAdmission?.machineAdmission.role;
            const routing = {
                serverIdentityId: await getServerIdentityId(), machineId,
                ...(admittedMachineRole ? { admittedMachineRole } : {}),
                ...(capturedMachineAdmission?.admittedTeamIds ? { admittedMachineTeamIds: capturedMachineAdmission.admittedTeamIds } : {}),
                ...(capturedMachineAdmission?.sessionPresetAcquisition
                    ? { sessionPresetAcquisition: capturedMachineAdmission.sessionPresetAcquisition } : {}),
                actionId: request.actionId, requestId: request.envelope.requestId ?? randomUUID(),
                ...(request.homeMcp ? { homeMcp: true as const } : {}),
                ...(machineRuntimeDemand ? { machineRuntimeDemand } : {}),
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(request.envelope), target,
                ...(request.envelope.idempotencyKey === undefined ? {} : { idempotencyKey: request.envelope.idempotencyKey }),
                ...(pendingResetStartAdmission ? { pendingResetStartAdmission } : {}),
                ...(approvalDecisionAdmission ? { approvalDecisionAdmission } : {}),
                ...(deploymentPreparationAdmission ? { deploymentPreparationAdmission } : {}),
                ...(presetPreparationAdmission ? { presetPreparationAdmission } : {}),
                ...(deploymentReadAdmission ? { deploymentReadAdmission } : {}),
                ...(registryAppUpdateAdmission ? { registryAppUpdateAdmission } : {}),
                ...discussionOperands,
                ...sessionBatchOperands,
                ...(teamCredentialResourceId === undefined ? {} : { teamCredentialResourceId }),
                ...(handoffAdmission ? { handoffAdmission } : {}),
                ...(request.managedContinuation ? { managedContinuation: request.managedContinuation } : {}),
                ...(managedAdmission ? { managedAdmission } : {}),
                ...(request.sessionActionSource ? { sessionActionSource: request.sessionActionSource } : {}),
            };
            const context = { ...(request.workflowAdmission ? { workflowAdmission: request.workflowAdmission } : {}),
                ...(request.managedCreationAdmission ? { managedCreationAdmission: request.managedCreationAdmission } : {}),
                ...(capturedMachineAdmission?.managedCreationRecovery ? { managedCreationRecovery: true as const } : {}),
                managedMachineAdmission: capturedMachineAdmission,
                requestEnvelope: request.envelope,
                verifiedPresentAccountCredential: request.verifiedPresentAccountCredential,
                input: projectExternalActionMintInput({
                    actionId: request.actionId, envelope: request.envelope,
                    deploymentMetadataReceiptId, deploymentMetadataEnvironmentId,
                    presetPreparationAdmission, deploymentNativeAdmission, managedInput: managedAdmission?.input,
                }),
                ...(contributedAction ? { contributedAction } : {}),
                deploymentNativeAdmission,
                deploymentLinkEnvironmentId,
                ...(deploymentLinkReplacement ? { deploymentLinkReplacement } : {}),
                browserSessionId: request.envelope.v === 2 ? request.envelope.browserSessionId : undefined,
                workspaceSyncAdmission: request.envelope.v === 2 ? request.envelope.workspaceSyncAdmission : undefined,
                sessionSpawnInputKind: request.envelope.v === 1 ? 'public_api' as const : 'canonical_admission' as const,
                ...(request.sessionActionSource ? { resolveCurrentSessionMachine: resolveSessionMachine } : {}) };
            const principal = request.principal;
            if ('authentication' in principal) {
                const { authority: _authority, authentication, ...provenance } = principal;
                return authentication.kind === 'account'
                    ? mintExecutionAuthorization({ ...routing, ...provenance, authentication }, context)
                    : mintExecutionAuthorization({ ...routing, ...provenance, authentication }, context);
            }
            const { authority: _authority, ...provenance } = principal;
            return mintExecutionAuthorization({ ...routing, ...provenance }, context);
        };
        let encryptedAcquireRequester = false;
        if (request.actionId === 'machines.managed.acquire') {
            if (target.kind !== 'machine' || !request.envelope.requestId) {
                return { kind: 'invalid_request', errorCode: 'invalid_envelope',
                    ...(request.envelope.requestId ? { requestId: request.envelope.requestId } : {}) };
            }
            const actor = await db.account.findUnique({ where: { id: request.principal.accountId }, select: { encryptionMode: true } });
            const mode = actor ? resolveEffectiveAccountEncryptionModeFromAccountRow(actor) : null;
            if (mode?.status !== 'ready' || !isExternalActionRequestVersionAllowedForAccountModeV1({ accountEncryptionMode: mode.mode,
                envelopeVersion: request.envelope.v })) {
                return { kind: 'invalid_request', errorCode: 'invalid_encrypted_envelope', requestId: request.envelope.requestId };
            }
            encryptedAcquireRequester = mode.mode === 'e2ee';
            const projected = readExternalActionManagedAcquireAdmission(request.envelope);
            if (!projected) {
                return { kind: 'invalid_request', errorCode: 'invalid_envelope', requestId: request.envelope.requestId };
            }
            const review = resolveManagedAcquireReviewV1(projected.input);
            const admission = capturedMachineAdmission ? undefined : await resolveExternalActionExecutionMachineAdmissionInTx(db, {
                actorAccountId: request.principal.accountId, carrier: 'home_relay',
                machineId, actionId: request.actionId, envelope: request.envelope, ...requesterContext,
                ...(executionAuthorization ? { executionBinding: executionAuthorization.binding } : {}),
                authentication: { authenticationAuthority: request.principal.authority,
                    authenticationEvidence: 'authentication' in request.principal ? request.principal.authentication.evidence : undefined } });
            if (admission && admission.kind !== 'admitted') return createPlacementError({ code: 'credential_scope_denied',
                refusalBranch: 'managed_machine_not_authorized', requestId: request.envelope.requestId, machineId,
                failureCause: projectExternalActionMachineAdmissionRefusalCause(admission) });
            if (admission) {
                const { kind: _kind, ...nativeAdmission } = admission;
                capturedMachineAdmission = nativeAdmission;
            }
            // No computer manages this preset: the asking one carries the request, and its own signed admission has the Home make the computer.
            const homeMade = !review.controller && projected.input.selection.kind === 'preset' && !projected.continuationPresent
                && (!('grant' in request.principal) || isApiTokenPlacementWithinTargetsV1(request.principal.grant.targets, projected.input.selection));
            if (!homeMade && (review.controller?.machineId !== machineId || review.controller.installationId !== capturedMachineAdmission?.installationId)) {
                return createPlacementError({ code: 'target_unavailable', refusalBranch: 'managed_controller_mismatch',
                    requestId: request.envelope.requestId, machineId });
            }
            let admissionStarted = false;
            try {
                executionAuthorization ??= await mint();
                const principal = request.admittedMachine
                    ? { authority: request.principal.authority, authenticationEvidence: request.admittedAuthenticationEvidence }
                    : await verifyCurrentExternalActionPrincipal(executionAuthorization.binding);
                if (!principal) return createPlacementError({ code: 'target_unavailable', refusalBranch: 'principal_not_current',
                    requestId: request.envelope.requestId, machineId });
                if (!await isCurrentRequest(executionAuthorization)) return invalidEncryptedRequest();
                admissionStarted = true;
                // An opaque request with unresolved public policy is inserted by
                // the same signed native admission after the custodian opens it.
                // The unchanged root envelope binds that first write to this proof.
                const attaching = projected.input.selection.kind === 'one-off' && projected.input.selection.attachWorkspace === true;
                if (!attaching && !homeMade && review.retention !== undefined && review.wakeOnAcceptedMessage !== undefined) managedAdmission = await admitManagedAcquire({ custodianAccountId: executionAuthorization.binding.custodianAccountId,
                    requesterAccountId: request.principal.accountId,
                    managedAcquireDelegation: executionAuthorization.binding.managedAcquireDelegation,
                    authentication: { authenticationAuthority: principal.authority,
                        authenticationEvidence: principal.authenticationEvidence },
                    requestEnvelopeDigest: executionAuthorization.binding.requestEnvelopeDigest,
                    input: { input: projected.input, continuationPresent: projected.continuationPresent, requestId: request.envelope.requestId } });
            } catch (error) {
                const cause = error instanceof ExternalActionAdmissionUnexpectedError ? error.cause : error;
                if (cause instanceof ApiTokenOperationError) return createPlacementError({
                    code: cause.code === 'credential_scope_denied' ? 'credential_scope_denied' : 'target_unavailable',
                    refusalBranch: cause.code === 'credential_scope_denied'
                        ? 'managed_credential_scope_denied' : 'managed_acquire_unavailable',
                    refusalCode: cause.code,
                    failureCause: projectActionFailureCauseV1(cause, 'machines.managed.acquire'),
                    requestId: request.envelope.requestId, machineId,
                });
                if (error instanceof ManagedMachineError) {
                    if (request.envelope.v === 1) return { kind: 'response', prepared: prepareExternalActionResponseEnvelopeV1({
                        v: 1, actionId: request.actionId, requestId: request.envelope.requestId,
                        execution: { ok: false, errorCode: error.code, error: error.code,
                            failureCause: projectActionFailureCauseV1(error, 'machines.managed.acquire') } }) };
                    return createPlacementError({
                        code: error.code === 'permission_denied' ? 'credential_scope_denied'
                            : error.code === 'preset_limit_reached' ? 'preset_limit_reached' : 'target_unavailable',
                        refusalBranch: error.code === 'permission_denied'
                            ? 'managed_credential_scope_denied' : 'managed_acquire_unavailable',
                        refusalCode: error.code,
                        failureCause: projectActionFailureCauseV1(error, 'machines.managed.acquire'),
                        requestId: request.envelope.requestId, machineId,
                    });
                }
                let admissionCommitted: boolean | null = error instanceof ExternalActionAdmissionUnexpectedError
                    ? error.admissionCommitted : admissionStarted ? null : false;
                try {
                    const retained = await db.managedMachine.findUnique({ where: {
                        homeId_admittedActionRequestId: { homeId: review.homeId, admittedActionRequestId: request.envelope.requestId },
                    }, select: { id: true } });
                    if (retained) admissionCommitted = true;
                } catch { admissionCommitted = null; /* Prior admission may also be unavailable. */ }
                throw new ExternalActionAdmissionUnexpectedError(cause, admissionCommitted);
            }
        }
        const dispatchAdmitted = async (): Promise<ExternalActionDaemonDispatchResult> => {
        // A person's own API key starts one Session on a Machine: the Machine owner decides where it may run.
        const apiTokenStart = request.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1 && 'grant' in request.principal
            && target.kind === 'machine' && request.envelope.v === 1 && !request.homeMcp && !request.executionAuthorization
            && !request.workflowAdmission && !request.managedCreationAdmission && !request.managedContinuation
            && !request.sessionActionSource && !request.envelope.handoffAdmission ? request.envelope : undefined;
        const requiredSessionInputAdmissionProtocolVersion = requiresSessionInputAdmissionV2(request)
            ? 2 as const
            : undefined;
        let finiteWake: Awaited<ReturnType<typeof prepareManagedFiniteActionWake>> | undefined;
        const finiteSignal = options.signal ?? new AbortController().signal;
        const managedWakeRoot = isExternalActionManagedWakeRootV1({ actionId: request.actionId, machineId, target, machineRuntimeDemand });
        if (request.managedContinuation) executionAuthorization ??= await mint();
        const machine = await runDispatchPhase('machine_resolution', machineId, () => (
            resolveMachine({
                accountId: request.principal.accountId,
                machineId,
                ...(capturedMachineAdmission ? { capturedMachineAdmission }
                    : { onAdmission: (admission: ExternalActionDispatchMachineAdmission) => { capturedMachineAdmission = admission; } }),
                onRunnerAdmission: () => { runnerAdmission = true; },
                ...(apiTokenStart ? { requesterStart: { kind: 'session' as const, signIn: 'api_token' as const } } : {}),
                actionId: request.actionId,
                ...requesterContext,
                ...(request.workflowAdmission ? { workflowAdmission: request.workflowAdmission } : {}),
                ...(request.managedCreationAdmission ? { managedCreationAdmission: request.managedCreationAdmission } : {}),
                ...(executionAuthorization ? { executionBinding: executionAuthorization.binding } : {}),
                ...(executionAuthorization && capturedMachineAdmission
                    ? { admittedDelivery: true as const } : {}),
                ...(!request.executionAuthorization ? { envelope: request.envelope } : {}),
                ...((executionAuthorization?.binding.handoffAdmission ?? request.envelope.handoffAdmission)
                    ? { handoffAdmission: executionAuthorization?.binding.handoffAdmission ?? request.envelope.handoffAdmission } : {}),
                requiredExternalActionExecutionAuthorization: true,
                ...(requiredSessionInputAdmissionProtocolVersion === undefined
                    ? {}
                    : { requiredSessionInputAdmissionProtocolVersion }),
            })
        ), request.envelope.requestId);
        if (machine.kind === 'failed') {
            return createPlacementError({ code: projectDispatchPhaseFailureCode(machine), refusalBranch: 'phase_exception',
                requestId: request.envelope.requestId, machineId, phaseFailure: machine });
        }
        const availability = typeof machine.value === 'string' ? machine.value : machine.value.kind;
        const machineAvailabilityDiagnostic = typeof machine.value !== 'string' && machine.value.kind === 'unavailable'
            ? machine.value.diagnostic : undefined;
        const admissionRefusalCause = typeof machine.value !== 'string' && machine.value.kind === 'not_owned'
            ? machine.value.failureCause : undefined;
        const acknowledgeUnavailableAcquire = (managedId: string,
            diagnostic: MachineAvailabilityDiagnosticV1 | undefined): ExternalActionDaemonDispatchResult =>
            request.envelope.v === 1
                ? { kind: 'response', prepared: prepareExternalActionResponseEnvelopeV1({ v: 1,
                    actionId: request.actionId, requestId: request.envelope.requestId,
                    execution: { ok: true, result: { managedId } } }) }
                : createPlacementError({ code: 'target_unavailable',
                    refusalBranch: 'managed_machine_unavailable_after_admission', requestId: request.envelope.requestId,
                    machineId, availability: 'unavailable', managedAdmission: { managedId },
                    machineAvailabilityDiagnostic: diagnostic });
        if (availability !== "available") {
            if (managedAdmission && availability === 'unavailable') {
                return acknowledgeUnavailableAcquire(managedAdmission.machine.id, machineAvailabilityDiagnostic);
            }
            if (availability === "external_action_update_required") {
                return createPlacementError({ code: 'encrypted_action_unsupported',
                    refusalBranch: 'machine_external_action_update_required', requestId: request.envelope.requestId,
                    machineId, availability });
            }
            if (availability === "session_input_update_required") {
                return createPlacementError({ code: 'session_input_target_update_required',
                    refusalBranch: 'machine_session_input_update_required', requestId: request.envelope.requestId,
                    machineId, availability });
            }
            return createPlacementError({
                code: admissionRefusalCause?.errorCode === MACHINE_MANAGE_REQUIRED ? MACHINE_MANAGE_REQUIRED
                    : target.kind === 'machine' && availability === 'not_owned' ? 'target_not_local' : 'target_unavailable',
                refusalBranch: availability === 'not_owned' ? 'machine_not_owned' : 'machine_unavailable',
                requestId: request.envelope.requestId, machineId, availability, machineAvailabilityDiagnostic,
                failureCause: admissionRefusalCause,
            });
        }
        if (options.signal?.aborted) {
            return createPlacementError({ code: 'target_unavailable', refusalBranch: 'aborted',
                requestId: request.envelope.requestId, machineId });
        }

        if (apiTokenStart && 'grant' in request.principal && capturedMachineAdmission?.requesterStart?.placement === 'scoped') {
            const { principal } = request;
            const refusal = await runDispatchPhase('execution_authorization', machineId, () => readApiTokenGuestStartRefusal({
                principal, actionInput: apiTokenStart.input }), request.envelope.requestId);
            if (refusal.kind === 'failed') return createPlacementError({ code: projectDispatchPhaseFailureCode(refusal),
                refusalBranch: 'phase_exception', requestId: request.envelope.requestId, machineId, phaseFailure: refusal });
            if (refusal.value) return { kind: 'response', prepared: prepareExternalActionResponseEnvelopeV1({ v: 1,
                actionId: request.actionId, requestId: request.envelope.requestId, execution: refusal.value }) };
        }
        // A person's own API key stops their Session on somebody else's Machine: Home sends the Stop their app would send.
        const stopInput = request.actionId === SESSION_STOP_ACTION_ID_V1 && 'grant' in request.principal
            && request.envelope.v === 1 && !request.executionAuthorization && !request.workflowAdmission && !request.sessionActionSource
            && capturedMachineAdmission && capturedMachineAdmission.actorAccountId !== capturedMachineAdmission.custodianAccountId
            ? SessionStopInputSchema.safeParse(request.envelope.input) : undefined;
        const stopPresence = params.sessionPublisherPresence;
        const apiTokenStop = stopInput?.success && stopInput.data.sessionId === sessionId && sessionId
            && stopPresence?.captureExplicitMachineStop && stopPresence.finalizeExplicitMachineStop
            ? { params: { sessionId }, capture: stopPresence.captureExplicitMachineStop, finalizeExplicitMachineStop: stopPresence.finalizeExplicitMachineStop }
            : undefined;
        if (apiTokenStop) {
            const refusal = await runDispatchPhase('execution_authorization', machineId, () => readApiTokenGuestRulesRefusal({
                principal: request.principal, actionId: SESSION_STOP_ACTION_ID_V1, actionInput: stopInput?.data,
                surface: request.homeMcp ? 'mcp' : 'api',
                asksFirst: 'Stopping a Session must be approved first, and an API key can’t ask for that on a Machine somebody else owns. Stop it in the Happier app.',
            }), request.envelope.requestId);
            if (refusal.kind === 'failed') return createPlacementError({ code: projectDispatchPhaseFailureCode(refusal),
                refusalBranch: 'phase_exception', requestId: request.envelope.requestId, machineId, phaseFailure: refusal });
            if (refusal.value) return { kind: 'response', prepared: prepareExternalActionResponseEnvelopeV1({ v: 1,
                actionId: request.actionId, requestId: request.envelope.requestId, execution: refusal.value }) };
        }
        if (managedWakeRoot) {
            const wake = await runDispatchPhase('managed_finite_wake', machineId, async () => {
                executionAuthorization ??= await mint();
                const originalAuthorization = executionAuthorization;
                if (!await isCurrentRequest(originalAuthorization)) return null;
                return await prepareManagedFiniteActionWake({ io: params.io, actionOrigin: originalAuthorization,
                    signal: finiteSignal, forwardRpc,
                    isOriginalSourceCurrent: () => hasCurrentExternalActionSessionSource(originalAuthorization.binding) });
            }, request.envelope.requestId);
            if (wake.kind === 'failed') return createPlacementError({ code: projectDispatchPhaseFailureCode(wake),
                refusalBranch: 'phase_exception', requestId: request.envelope.requestId, machineId, phaseFailure: wake });
            if (!wake.value) return invalidEncryptedRequest();
            finiteWake = wake.value;
            if (finiteWake.kind === 'submitted-unknown') return { kind: 'submitted_unknown', cause: { reason: 'managed_wake_unconfirmed' } };
            if (finiteWake.kind === 'unavailable') return createPlacementError({ code: 'target_unavailable',
                refusalBranch: 'finite_wake_unavailable', requestId: request.envelope.requestId, machineId,
                failureCause: finiteWake.failureCause ?? ((finiteWake.reason ?? finiteWake.controllerErrorCode) === undefined
                    ? undefined : readActionFailureCauseV1({ phase: 'machines.managed.wake', errorClass: 'Error', errorCode: 'target_unavailable',
                        nativeErrorReason: finiteWake.reason ?? finiteWake.controllerErrorCode, httpStatus: null })),
            });
        }
        const authorization = await runDispatchPhase('execution_authorization', machineId, async () => (
            executionAuthorization ?? await mint()
        ), request.envelope.requestId);
        if (authorization.kind === 'failed') {
            if (authorization.authorizationRefusalCode === 'credential_scope_denied') {
                return createPlacementError({ code: 'credential_scope_denied', refusalBranch: 'credential_scope_denied',
                    requestId: request.envelope.requestId, machineId, phaseFailure: authorization,
                    ...(authorization.grantReason === null ? {} : { credentialScopeDiagnostic: {
                        admissionStage: 'execution_authorization',
                        grantReason: authorization.grantReason,
                        ...(authorization.grantReason === 'action_not_granted' ? { actionId: request.actionId } : {}),
                    } }),
                });
            }
            return createPlacementError({ code: projectDispatchPhaseFailureCode(authorization), refusalBranch: 'phase_exception',
                requestId: request.envelope.requestId, machineId, phaseFailure: authorization });
        }
        const currentAuthorization = authorization.value;
        const accountTransportOwner = readAccountActionTransportOwner(currentAuthorization, request.envelope, runnerAdmission);
        if (accountTransportOwner !== null && request.envelope.v === 2) {
            const { envelope } = request;
            const admission = await runDispatchPhase('account_transport_admission', machineId,
                () => isAccountActionTransportCiphertextAllowed(accountTransportOwner, currentAuthorization, envelope), request.envelope.requestId);
            if (admission.kind === 'failed') emitDispatchPhaseWitness(admission, machineId, { refusalBranch: 'phase_exception',
                requestId: request.envelope.requestId });
            if (admission.kind === 'failed' || !admission.value) return invalidEncryptedRequest();
        }
        const daemonPrincipal = request.admittedMachine ? request.principal
            : projectExternalActionBoundPrincipal(currentAuthorization.binding, request.principal, request.principal.authority);
        if (!daemonPrincipal) return createPlacementError({ code: 'credential_scope_denied',
            refusalBranch: 'execution_authorization_invalid', requestId: request.envelope.requestId, machineId });

        let machineAdmission: SocketRpcMachineAdmissionContextV1 | undefined;
        if (capturedMachineAdmission) {
            machineAdmission = {
                actorAccountId: capturedMachineAdmission.actorAccountId,
                custodianAccountId: capturedMachineAdmission.custodianAccountId,
                machineId: capturedMachineAdmission.machineId,
                installationId: capturedMachineAdmission.installationId,
                role: capturedMachineAdmission.role,
                encryptionMode: capturedMachineAdmission.encryptionMode,
                ...(capturedMachineAdmission.admittedTeamIds?.length
                    ? { admittedTeamIds: capturedMachineAdmission.admittedTeamIds } : {}),
                ...(capturedMachineAdmission.metadataVersion !== undefined
                    ? { metadataVersion: capturedMachineAdmission.metadataVersion } : {}),
                ...(capturedMachineAdmission.structuredMessageRouting !== undefined
                    ? { structuredMessageRouting: capturedMachineAdmission.structuredMessageRouting } : {}),
            };
        }
        const placement: ExternalActionDaemonPlacementV1 = {
            machineId,
            target: { kind: "machine", machineId },
        };
        const requestId = options.signal ? randomUUID() : null;
        let targetSocketId: string | null = null;
        const cancellation = options.continuation?.cancellation ?? (requestId && options.signal
            ? {
                targetRequestId: requestId,
                signal: options.signal,
                onTargetSelected: (targetSocket: RpcAckResponseEmitter) => {
                    targetSocketId = targetSocket.id;
                },
            }
            : null);
        const cancelTarget = (): void => {
            if (!targetSocketId || !requestId) return;
            try {
                params.io.to(targetSocketId).emit(SOCKET_RPC_EVENTS.CANCEL, { requestId });
            } catch (error) {
                const failure = recordDispatchPhaseFailure('daemon_cancel', error, machineId,
                    request.envelope.requestId);
                emitDispatchPhaseWitness(failure, machineId, {
                    refusalBranch: 'phase_exception',
                    ...(request.envelope.requestId === undefined ? {} : { requestId: request.envelope.requestId }),
                });
                // Cancellation is best effort at the transport boundary.
            }
        };
        // Session birth owns its lifetime once the guest receives the request.
        // The HTTP signal still retires target discovery and the ACK waiter.
        const cancelTargetSignal = request.actionId === 'session.spawn_new' || options.continuation ? undefined : options.signal;
        cancelTargetSignal?.addEventListener("abort", cancelTarget, { once: true });

        const callParams = {
            actionId: request.actionId,
            envelope: request.envelope,
            principal: daemonPrincipal,
            placement,
            executionAuthorization: currentAuthorization,
            ...(request.sessionCollectorSource ? { sessionCollectorSource: request.sessionCollectorSource } : {}),
        } satisfies ExternalActionDaemonDispatchRequest;
        // Only operation controls with an already visible ID can contribute this
        // join. The V2 operation ID belongs to the target's sealed input.
        const operationInput = request.envelope.v === 1
            && (request.actionId === ACTION_OPERATION_GET_ACTION_ID_V1 || request.actionId === ACTION_OPERATION_CANCEL_ACTION_ID_V1)
            ? request.envelope.input : undefined;
        const operationId = operationInput && typeof operationInput === 'object'
            && 'operationId' in operationInput && typeof operationInput.operationId === 'string'
            ? operationInput.operationId : undefined;
        const capturedStop = await apiTokenStop?.capture({ binding: { accountId: request.principal.accountId, machineId,
            sessionId: apiTokenStop.params.sessionId } });
        const answerApiTokenStop = async (stopped: Readonly<{ sessionId: string }>, answer: unknown): Promise<ExternalActionDaemonDispatchResult> => {
            const stop = StopSessionResultSchema.safeParse(answer);
            const refusal = stop.success ? undefined : ActionExecuteFailureSchema.safeParse(answer);
            const sessionInactive = !(await db.session.findUnique({ where: { id: stopped.sessionId }, select: { active: true } }))?.active;
            const result = stop.success ? stop.data : { status: 'incomplete' as const, reason: 'target_daemon_unavailable' as const };
            const output: SessionStopResult = result.status !== 'stopped'
                ? { ...stopped, stopped: false, stopOutcome: projectSessionStopOutcomeV1({ result, sessionInactive,
                    notFoundReason: 'target_session_not_found' }) }
                : sessionInactive ? { ...stopped, stopped: true }
                    : { ...stopped, stopped: false, stopOutcome: { status: 'stopped_projection_unconfirmed', reason: 'relay_inactive_not_observed' } };
            return { kind: 'response', prepared: prepareExternalActionResponseEnvelopeV1({ v: 1, actionId: request.actionId,
                requestId: request.envelope.requestId, execution: refusal?.success ? refusal.data : { ok: true, result: output } }) };
        };
        // The Session no longer runs on this Machine: there is nothing to send.
        if (apiTokenStop && capturedStop?.status === 'rejected') return answerApiTokenStop(apiTokenStop.params, { status: 'not_found' });
        const relay = {
            io: params.io,
            targetUserId: currentAuthorization.binding.custodianAccountId,
            method: `${machineId}:${apiTokenStop ? RPC_METHODS.STOP_SESSION
                : options.continuation ? RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW : EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1}`,
            timeoutMs: null,
            authorization: apiTokenStop ? { kind: SOCKET_RPC_AUTHORIZATION_CONTEXT_KINDS.SESSION_WRITE,
                sessionId: apiTokenStop.params.sessionId, authority: 'sessionOwner' as const } : ACTION_API_SERVER_ORIGIN,
            ...(apiTokenStop ? { transportResponseEnvelopeVersion: 1 as const } : {}),
            outerRequestId: request.envelope.requestId,
            operationId,
            ...requesterContext,
            ...(machineAdmission ? { machineAdmission } : {}),
            admittedMachineTarget: capturedMachineAdmission ?? currentAuthorization.binding,
            ...(capturedMachineAdmission?.disconnectedDiagnostic
                ? { disconnectedMachineDiagnostic: capturedMachineAdmission.disconnectedDiagnostic } : {}),
        } as const;
        let forwarded: DispatchPhaseResult<RpcForwardResult>;
        let submittedUnknown = false;
        try {
            forwarded = await runDispatchPhase('daemon_forward', machineId, () => forwardRpc({
                ...relay,
                callParams: apiTokenStop?.params ?? callParams,
                onSubmittedUnknown: () => {
                    submittedUnknown = true;
                },
                ...(finiteWake?.kind === 'ready' ? { callerLifetime: { signal: finiteSignal, isCurrent: finiteWake.isCurrent } } : {}),
                ...(cancellation ? { cancellation } : {}),
                ...(options.continuation ? { continuationReturn: options.continuation.returnTo } : {}),
            }), request.envelope.requestId);
        } finally {
            cancelTargetSignal?.removeEventListener("abort", cancelTarget);
        }
        const signal = options.signal;
        if (submittedUnknown && (forwarded.kind === 'failed' || !forwarded.value.ok)
            && request.actionId === 'session.spawn_new' && targetSocketId && signal && !signal.aborted) {
            const previousSocketId = targetSocketId;
            const disconnectedAfterSubmit = forwarded.kind === 'ready' && !forwarded.value.ok
                && 'errorCode' in forwarded.value && forwarded.value.errorCode === RPC_ERROR_CODES.OUTCOME_UNKNOWN;
            const recovered = await runDispatchPhase('daemon_forward', machineId, async () => {
                // A resource-bound sandbox keeps Action custody on its paired controller.
                // Unclassified ACK failures retain the enrolled-guest recovery path.
                if (!disconnectedAfterSubmit && !await readManagedGuestActivityPublicationRowInTx(db, {
                    accountId: relay.targetUserId, machineId, installationId: relay.admittedMachineTarget.installationId,
                })) return null;
                if (!await isCurrentRequest(currentAuthorization)) return null;
                // Only the replacement socket observes birth. The original effect is never resubmitted.
                return forwardRpc({
                    ...relay,
                    callerSocketId: previousSocketId,
                    callerLifetime: { signal, isCurrent: async () => !signal.aborted },
                    cancellation: { targetRequestId: randomUUID(), signal, onTargetSelected: () => {} },
                    callParams: { ...callParams, observeSessionBirth: true } satisfies ExternalActionDaemonDispatchRequest,
                });
            }, request.envelope.requestId);
            if (recovered.kind === 'ready' && recovered.value?.ok) forwarded = { kind: 'ready', value: recovered.value };
        }
        if (forwarded.kind === 'failed' || !forwarded.value.ok) {
            // Read only plaintext transport diagnostics, never an encrypted Action result or RPC prose.
            const diagnostic = forwarded.kind === 'ready' && 'machineAvailabilityDiagnostic' in forwarded.value
                ? forwarded.value.machineAvailabilityDiagnostic : undefined;
            if (managedAdmission && !submittedUnknown && diagnostic) {
                return acknowledgeUnavailableAcquire(managedAdmission.machine.id, diagnostic);
            }
            const refusal = forwarded.kind === 'ready' && 'errorCode' in forwarded.value
                ? ClientActionRpcFailureCodeV1Schema.safeParse(forwarded.value.errorCode) : null;
            const cause = forwarded.kind === 'ready' && 'failureCause' in forwarded.value
                ? ActionFailureCauseV1Schema.safeParse(forwarded.value.failureCause) : null;
            return submittedUnknown
                ? { kind: "submitted_unknown", cause: { reason: 'daemon_acknowledgement_lost' } }
                : createPlacementError({
                    code: forwarded.kind === 'failed' ? projectDispatchPhaseFailureCode(forwarded)
                        : refusal?.success ? refusal.data : 'target_unavailable',
                    refusalBranch: forwarded.kind === 'failed' ? 'phase_exception'
                        : options.signal?.aborted ? 'aborted' : 'daemon_forward_not_ok',
                    requestId: request.envelope.requestId, machineId, actionId: request.actionId,
                    ...(refusal?.success ? { relayCode: refusal.data } : {}),
                    ...(cause?.success ? { failureCause: cause.data } : {}),
                    machineAvailabilityDiagnostic: diagnostic,
                    ...(forwarded.kind === 'failed' ? { phaseFailure: forwarded } : {}),
                });
        }

        if (apiTokenStop && capturedStop) {
            await settleExplicitMachineStop({ presence: apiTokenStop, captured: capturedStop, sessionId: apiTokenStop.params.sessionId,
                acknowledgement: forwarded.value.transportAcknowledgement });
            return answerApiTokenStop(apiTokenStop.params, forwarded.value.result);
        }
        const result = parseDaemonResponse(forwarded.value.result, {
            v: request.envelope.v,
            actionId: request.actionId,
            ...(request.envelope.requestId === undefined ? {} : { requestId: request.envelope.requestId }),
        });
        if (result?.kind === 'invalid_request' && result.errorCode === 'invalid_encrypted_envelope') {
            // The unknown cause carries `kind` and no reason; only a known cause names the daemon's closed reason.
            const refusalReason = result.failureCause && !('kind' in result.failureCause)
                ? result.failureCause.nativeErrorReason : undefined;
            emitDispatchPhaseWitness({ phase: 'daemon_envelope_admission',
                errorClass: 'DaemonAdmissionError', message: 'invalid_encrypted_envelope' }, machineId, {
                refusalBranch: 'daemon_envelope_rejected',
                ...(request.envelope.requestId === undefined ? {} : { requestId: request.envelope.requestId }),
                ...(refusalReason === undefined ? {} : { relayCode: refusalReason }),
            });
        }
        const rpcFailure = !result && forwarded.value.result && typeof forwarded.value.result === 'object'
            ? forwarded.value.result : null;
        const ownRefusal = ([MACHINE_SHARE_SYNC_PENDING, MACHINE_OWNER_SHARE_REQUIRED, ACCOUNT_MODE_DOWNGRADE_UNVERIFIED] as const)
            .find(code => rpcFailure && Reflect.get(rpcFailure, 'errorCode') === code);
        if (ownRefusal && rpcFailure && Reflect.get(rpcFailure, 'effectAttempted') === false) {
            // A Team Preset never asks its members for a share of the managing computer, so name the real reason.
            if (ownRefusal === MACHINE_OWNER_SHARE_REQUIRED && encryptedAcquireRequester
                && currentAuthorization.binding.managedAcquireDelegation) {
                const refusal = createTeamPresetEncryptedAccountFailure();
                return createPlacementError({ code: refusal.errorCode, refusalBranch: 'daemon_authorization_refused',
                    requestId: request.envelope.requestId, machineId, relayCode: ownRefusal, failureCause: refusal.failureCause });
            }
            return createPlacementError({ code: ownRefusal, refusalBranch: 'daemon_authorization_refused',
                requestId: request.envelope.requestId, machineId });
        }
        const rpcRefusal = rpcFailure
            ? ExternalActionSubmittedUnknownCauseV1Schema.safeParse({ reason: 'daemon_rpc_refused',
                errorCode: Reflect.get(rpcFailure, 'errorCode') }) : null;
        if (rpcRefusal?.success && rpcRefusal.data.reason === 'daemon_rpc_refused'
            && rpcRefusal.data.errorCode === RPC_ERROR_CODES.FORBIDDEN) {
            const cause = ActionFailureCauseV1Schema.safeParse(Reflect.get(forwarded.value.result as object, 'failureCause'));
            return createPlacementError({ code: 'credential_scope_denied', refusalBranch: 'daemon_authorization_refused',
                requestId: request.envelope.requestId, machineId, credentialScopeDiagnostic: {
                    admissionStage: 'daemon_rpc', errorCode: RPC_ERROR_CODES.FORBIDDEN,
                    ...(cause.success ? { failureCause: cause.data } : {}),
                } });
        }
        const response = result?.kind === 'response' ? result.prepared.response : undefined;
        // The request was admitted under the Account's write rule; its reply belongs to it and is not decided again.
        if (accountTransportOwner !== null && request.envelope.v === 2 && response?.v === 2
            && !isExternalActionResponseInRequestFrameV2(request.envelope.payload.c, response.payload.c)) {
            return { kind: 'submitted_unknown', cause: { reason: 'daemon_response_invalid' } };
        }
        return result
            ? result
            : request.envelope.v === 2
                ? { kind: "submitted_unknown", cause: rpcRefusal?.success ? rpcRefusal.data : { reason: 'daemon_response_invalid' } }
                : createPlacementError({ code: 'target_unavailable', refusalBranch: 'daemon_response_unparsable',
                    requestId: request.envelope.requestId, machineId });
        };
        const result = await dispatchAdmitted();
        if (managedAdmission && !managedAdmission.replayed && (result.kind === 'placement_error' && !result.managedAdmission
            || result.kind === 'invalid_request'
            || result.kind === 'response' && result.prepared.response.v === 1
                && !result.prepared.response.execution.ok)) {
            const admittedMachine = managedAdmission.machine;
            const settlement = await runDispatchPhase('managed_refusal_settlement', machineId,
                () => cancelManagedCreation({ actorAccountId: request.principal.accountId, input: {
                    homeId: admittedMachine.homeId, managedId: admittedMachine.id,
                    expectedIntentRevision: admittedMachine.intentRevision,
                } }, { onlyIfUnsubmitted: true }), request.envelope.requestId);
            if (settlement.kind === 'failed') emitDispatchPhaseWitness(settlement, machineId, {
                refusalBranch: 'phase_exception', requestId: request.envelope.requestId,
            });
        }
        return result;
    };
}
