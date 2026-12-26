import type { AgentExecutionTargetV1 } from '@happier-dev/protocol/agents/executionTargetV1';
import { lendAccountEncryptionObservation } from '@/sync/http/accountEncryptionObservationBinding';
import { Platform } from 'react-native';
import { createUiSessionRead } from './sessionReadAction';
import { isAvailableE2eeAutomationAccountEncryptionV1, resolveValidatedAutomationAccountEncryptionV1 } from '@happier-dev/protocol/automations/automationAccountCurrentnessV1';
import { resolveWorkflowDefinitionRefV1 } from '@happier-dev/protocol/workflows/workflowDefinitionResolverV1';
import { createPluginLocalizedTextResolver } from '@/sync/domains/plugins/ui/i18n';
import { projectWorkflowPluginSourceV1 } from '@happier-dev/protocol/workflows/workflowPluginSourceContractV1';
import { ExecutionRunGetResponseSchema } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { isExecutionRunTerminalStatus } from '@happier-dev/protocol/execution/runs/waitForTerminal';
import { isTerminalAutomationRunStateV3 } from '@happier-dev/protocol/automations/automationRunStateV3';
import { WorkflowRunSummaryV1Schema } from '@happier-dev/protocol/workflows/workflowProgressV1';
import { WorkflowActionOutputSchemasV1 } from '@happier-dev/protocol/workflows/actionsV1';
import type { ActionExecutorDeps, WorkflowActionExecute, WorkflowActionExecuteArgs } from '@happier-dev/protocol/actions/executor/types';
import { resolveHostStampedAuthority } from '@happier-dev/protocol/actions/invocationAuthority';
import { createWorkflowActorConsentPortV1, isWorkflowTriggerAgentCallerV1, readWorkflowTriggerSessionCapabilities, type WorkflowTriggerActionsDependencies } from '@happier-dev/protocol/actions/executor/workflowTriggerActions';
import type { ActionAutomationPortV1 } from '@happier-dev/protocol/actions/executor/actionAutomationAdmission';
import type { AutomationTemplateRetainedSessionV1 } from '@happier-dev/protocol/automations/automationTemplateStoredV1';
import { WorkflowStepExecutionSelectionSchema } from '@happier-dev/protocol/workflows/workflowV1';
import { ManagedGetOutputV1Schema, managedMachineActionEndpointPathV1, unwrapManagedMachineReadV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import {
    createAccountWorkflowTriggerActions,
    createWorkflowActionExecutor,
    createWorkflowDefinitionActions,
    createWorkflowAccountRunActionOwner,
    type WorkflowTriggerAutomationOperations,
} from '@happier-dev/protocol/actions';
import {
    SESSION_PULL_REQUEST_BINDING_ACTION_ID_V1,
    SessionPullRequestBindingInputV1Schema,
    SessionPullRequestBindingResultV1Schema,
    SESSION_PULL_REQUEST_LINKS_ACTION_ID_V1,
    SessionPullRequestLinksResultV1Schema,
    type SessionPullRequestBindingInputV1,
} from '@happier-dev/channels-protocol/v1';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc';
import type { SessionGoalGetRequestV1 } from '@happier-dev/protocol/sessions/work/state/sessionWorkStateRpc';
import { isWorkflowHostAdmittedChildActionIdV1 } from '@happier-dev/protocol/actions/clientDispatchV1';
import { ExternalActionTargetV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { WORKFLOW_RUN_INVOCATIONS_RETRY_ACTION_ID_V1, WORKFLOW_RUN_RESUME_ACTION_ID_V1, WORKFLOW_RUN_START_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { projectAccountEncryptionIdentity, readRpcRequestDisposition } from '@happier-dev/sync-client';
import { createAccountScopedCryptoMaterialSnapshotV1, type ReadAccountScopedPredecessorHistory } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { signAccountMlDsa65 } from '@happier-dev/protocol/crypto/accountMlDsa65';
import { withInstalledAccountRecoverySigningSeed } from './actionAccountAutomationArming';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { selectAdmittedMachinePresetReadProjectionV1 } from '@happier-dev/protocol/machines/managed/managedMachinePresetV1';

import { WorkflowActionFailureV1Schema, type WorkflowActionFailureV1 } from '@happier-dev/protocol/workflows/workflowProgressV1';
import { ActionExecuteFailureSchema, type ActionExecuteFailure, createActionExecuteFailureError, isActionOutcomeUnknownErrorCodeV1, projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { getRandomBytes } from '@/platform/cryptoRandom';
import { fetchAccountEncryptionCurrentness } from '@/sync/api/account/apiAccountEncryptionMode';
import { readAccountResourceSealRecipient } from '@/sync/api/account/readAccountResourceSealRecipient';
import { createMachinePresetActionClient } from '@/sync/api/machines/managedMachinePresets';
import { getServerFeaturesSnapshot } from '@/sync/api/capabilities/serverFeaturesClient';
import { resolveRuntimeFeatureDecisionFromSnapshot } from '@/sync/domains/features/featureDecisionRuntime';
import { isServerFeaturesProbeRetryable } from '@/sync/api/capabilities/serverFeaturesProbeRetryability';
import { isExplicitlyRetryableError } from '@/sync/runtime/connectivity/transientConnectivityErrors';
import { createWorkflowRunAccountStorage } from '@/sync/api/automations/apiWorkflowRunStorage';
import { createUiDeploymentActionDeps } from '@/sync/api/deployments/deploymentActions';
import { subscribeVisibleWorkflowRunListInvalidation } from '@/sync/domains/workflows/workflowRunListInvalidation';
import {
    AutomationApiError,
    createAutomationDefinition,
    deleteAutomationDefinition,
    getAutomationDefinition,
    listAutomationDefinitions,
    listAutomationDefinitionDetails,
    readAutomationTriggerEventDeclarations,
    reconcileAutomationDefinition,
    runAutomationDefinitionNow,
} from '@/sync/api/automations/apiAutomations';
import { deriveAccountScopedCryptoMaterialSnapshot, resolveAccountScopedCryptoMaterialFromCredentials } from '@/sync/domains/connectedServices/resolveAccountScopedCryptoMaterialFromCredentials';
import { resolveScopedAccountEncryption, resolveSessionContentReader } from '@/sync/encryption/scopedAccountEncryption';
import { areServerProfileIdentifiersEquivalent, buildHomeConnectionDescriptorForProfile, getServerProfileById } from '@/sync/domains/server/serverProfiles';
import { setHostedWorkflowCustody } from '@/sync/ops/settings/hostedWorkflowCustody';
import { readTrustedProvisionBroker, registerProvisionArm, withdrawProvisionArm } from '@/sync/ops/settings/provisionBroker';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { storage } from '@/sync/domains/state/storage';
import { sync } from '@/sync/sync';
import { getActiveServerAccountScope } from '@/sync/domains/scope/activeServerAccountScope';
import { areServerAccountScopesEqual } from '@/sync/domains/scope/serverAccountScope';
import { workflowRunStoreKey } from '@/sync/store/domains/workflowRuns';
import { invalidateAutomationReadAcquisitions } from '@/sync/api/automations/apiAutomationHttp';
import { AutomationRunStateV3Schema } from '@happier-dev/protocol/automations/automationRunStateV3';
import type { WorkflowRunSummaryV1 } from '@happier-dev/protocol/workflows/workflowProgressV1';
import { loadDaemonMergedProjectionCacheEntry, loadDaemonMergedProjectionInputs } from '@/agents/backendCatalog/loadDaemonMergedProjectionInputs';
import { projectedActionToDefinition } from '@/components/appShell/currentUiContext/contributedActionDefinition';
import { parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { createPluginUiProjectedActionResolver, isPluginProjectedActionExecutable } from '@/sync/domains/plugins/ui/projection';
import { mountedPluginUiSections } from '@/sync/domains/plugins/ui/projectionSections';
import { resolveSessionActionDefaultBackend } from '@/sync/domains/session/resolveSessionActionDefaultBackend';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { readSessionByIdHttp } from '@/sync/engine/sessions/sessionByIdHttp';
import { sessionRpcWithServerScope } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedSessionRpc';
import { runWithServerRequestAuthorityForServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import { readOwnSessionKeysOnMachine } from '@/sync/api/session/sessionDataKeyEnvelopesApi';
import { readSessionSnapshotForAuthority, SessionSnapshotReadError } from '@/sync/runtime/orchestration/serverScopedRpc/readSessionSnapshotForAuthority';
import { resolveSessionMachineId } from '@/sync/domains/session/external/resolveSessionMachineId';
import { resolveSessionWorkspaceRootForMachine } from '@happier-dev/protocol/sessions/metadata/sessionWorkspaceLocationV1';
import { bindPresentUserActionConfirmation } from './presentUserConfirmation';
import { randomUUID } from '@/platform/randomUUID';
import { createUiWorkflowTriggerPrepareArm } from './workflowTriggerArm';
import type { AutomationTriggerId } from '@happier-dev/protocol/automations/automationTriggerIdentity';
import type { WorkflowTriggerArmingPreset } from '@/sync/domains/workflows/triggerArmingCustody';
import { disarmHostedDataViewTriggers } from '@/sync/domains/workflows/hostedDataViewBroker';
import { createEncryptionFromAuthCredentials, readKeptRotatedAccountBinding } from '@/auth/encryption/createEncryptionFromAuthCredentials';
import { createRecoverySelectedResealHistoryReader } from '@happier-dev/protocol/auth/recoveryHistoryV1';
import { parseCompatSessionByIdResponse } from '@/sync/engine/sessions/sessionHttpCompat';
import { createSessionDataKeyHydrationPlan, hydrateSessionDataKeys, readSessionDataKeyCredentialKind } from '@/sync/encryption/sessionDataKeyHydration';
import { resolveAbsolutePath } from '@/utils/path/pathUtils';
import { listSessionsForVoiceTool } from '@/voice/tools/actionImpl/sessionList';
import { withActionAccountRequestSignal, type LazyActionAccountContext } from './actionAccountContext';
import { createUiAccountAction, resolveUiAccountActionFallbackMachineId } from './accountActionDeps';
import type { AccountActionTransport } from './accountActionTransport';
import { throwIfAborted } from '@/utils/runtime/abortSignals';
import { executeDefaultActionInCapturedAccount } from './lazyDefaultActionExecutor';
import { readMachineRows } from '@/sync/api/machines/machineRowsApi';
import { MACHINE_PREPARED_BIRTH_PROJECTION_V1 } from '@happier-dev/protocol/machines/machineReadBatchV1';
import { sealKeptWorkflowStartV1 } from '@happier-dev/protocol/automations/automationArmedWorkflowMaterialV1';
import type { MachinePublishedRowV1 } from '@happier-dev/protocol/machines/machineContentKeyTransitionV1';
import { WorkflowRunRecipientCensusResponseV1Schema } from '@happier-dev/protocol/workflows/workflowRunKeyV1';
import { requireMachineRequesterCustodyAccessV1 } from '@happier-dev/protocol/sessions/creation/requesterCustodyAccessV1';
import { readOpenedExecutorKeyPin } from '@/sync/api/externalActionAccountTransport';
import { loadMachineRowRecipientV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1';
import { prepareRequesterSessionForSpawn } from './requesterSessionSpawnPreparation';
import { prepareInstalledRequestSealerV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import type { WorkflowAccountRunActionDeps } from '@happier-dev/protocol/actions/executor/workflowRunActions';
import { machineRpcWithServerScope } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { readMachineWorkflowPluginSource } from '../machineWorkflowPluginSource';
import { createWorkflowMaterializationHostV1 } from '@happier-dev/protocol/actions/executor/workflowMaterializationHost';
import { formatWorkflowDefinitionRefV1, parseWorkflowDefinitionRefV1 } from '@happier-dev/protocol/workflows/workflowDefinitionRefV1';
import { listWorkflowRunTeamIdsV1 } from '@happier-dev/protocol/workflows/workflowRunVisibilityV1';
import { createUiAccountRoleSourceReader, readUiAccountRoleOverrides, readUiRequesterRoles } from '@/sync/ops/roles/roleSources';
import { readSelectedProfileCatalogProfileInContext } from '@/sync/api/account/apiProfileCatalog';
import { readAcpCatalogInContext } from '@/sync/api/account/apiAcpCatalog';
import { freezeWorkflowActionContractV1, readCompleteActionSpecV1 } from '@happier-dev/protocol/actions/actionCatalog';

function targetUnavailable(): never {
    throw Object.assign(new Error('target_unavailable'), { code: 'target_unavailable' });
}

export function isUnfilteredAccountDetailCensusRequest(
    input: Parameters<WorkflowTriggerAutomationOperations['listDetails']>[0],
): boolean {
    return Object.values(input).every(value => value === undefined);
}

/**
 * Resolves a Session for its trigger set under the captured Home. A missing owner projection
 * is hydrated through the canonical exact-Home reader without publishing into UI state. Only an opened
 * runtime's native-goal ownership is host-dependent, so only that check reaches the Session's
 * Machine (the same `session.goal.get` live path the CLI host reads); a closed Session needs none.
 */
export function createUiTriggerSessionResolver(account: LazyActionAccountContext): NonNullable<WorkflowTriggerActionsDependencies['resolveSession']> {
    return async (sessionId, caller, options) => {
        account.assertCurrent();
        if (!areServerProfileIdentifiersEquivalent(getActiveServerSnapshot().serverId, account.serverId)) targetUnavailable();
        const cachedSession = storage.getState().sessions[sessionId];
        const cachedOwner = cachedSession ? readSessionOwnerMetadataView(cachedSession) : null;
        const signal = caller?.signal ?? account.invocationSignal;
        const session = cachedOwner?.machineId?.trim() && cachedOwner.path?.trim() ? cachedSession
            : await runWithServerRequestAuthorityForServerAccountScope({
                scope: account.accountLifetime.scope, activeRequest: account.request,
            }, async (authority) => (await readSessionSnapshotForAuthority({
                authority: { ...authority, request: lendAccountEncryptionObservation((path: string, init?: RequestInit, options?: Parameters<typeof authority.request>[2]) => authority.request(path,
                    { ...init, ...(signal ? { signal } : {}) }, options), authority.request) },
                sessionId, isCurrent: account.accountLifetime.isCurrent,
            })).session);
        account.assertCurrent();
        throwIfAborted(signal);
        const ownerMetadata = session ? readSessionOwnerMetadataView(session) : null;
        const machineId = ownerMetadata?.machineId?.trim();
        const directory = ownerMetadata?.path?.trim();
        if (!session || !machineId || !directory) targetUnavailable();
        const agentTarget = resolveSessionActionDefaultBackend({ session })?.agentTarget;
        const selection = agentTarget ? WorkflowStepExecutionSelectionSchema.safeParse({
            agentTarget, ...(ownerMetadata?.permissionMode ? { permissionMode: ownerMetadata.permissionMode } : {}),
        }) : null;
        const facts = { project: { machineId, directory }, ...(selection?.success ? { executionSelection: selection.data } : {}) };
        if (session.active !== true) return { ...facts, nativeGoalOwner: false };
        if (options?.checkNativeGoalOwner !== true) return { ...facts, nativeGoalOwner: null };
        const capabilities = await readWorkflowTriggerSessionCapabilities(payload =>
            withActionAccountRequestSignal(account, caller?.signal, signal => sessionRpcWithServerScope<unknown, SessionGoalGetRequestV1>({
                sessionId, serverId: account.serverId, method: SESSION_RPC_METHODS.SESSION_GOAL_GET,
                payload, timeoutMs: null, signal,
            })).catch(() => null), options.rolePolicy);
        account.assertCurrent();
        return { ...facts, ...capabilities };
    };
}

type WorkflowStartConfirmation = Readonly<{
    reviewDigest?: string;
    /** On another person's Machine, what the person confirmed about their sign-in there. */
    requesterDisclosure?: NonNullable<WorkflowActionExecuteArgs['context']['presentUserConfirmation']>['requesterDisclosure'];
    /** The Workflow files the person agreed to in that Machine's review, by path. */
    agreedWorkflowFiles?: Readonly<Record<string, string>>;
}>;

/** Compose Account content owners and the existing exact-Machine effect relay. */
export async function readUiWorkflowRoleSelection(
    account: LazyActionAccountContext,
    roleIds: readonly string[],
    signal?: AbortSignal,
    readRoleSources = createUiAccountRoleSourceReader(account),
) {
    const [roleSourceInventory, overrides] = await Promise.all([
        readRoleSources(signal, { roleIds }),
        readUiAccountRoleOverrides(account, signal),
    ]);
    account.assertCurrent();
    if (overrides.status !== 'ready') {
        throw Object.assign(new Error('account_role_overrides_unavailable'), { code: 'account_role_overrides_unavailable' });
    }
    return { roleSourceInventory, settingsOverrides: overrides.overrides };
}

export type UiWorkflowAction = WorkflowActionExecute
    & ((args: WorkflowActionExecuteArgs, confirmation: WorkflowStartConfirmation) => ReturnType<WorkflowActionExecute>)
    & Readonly<{
    actionAutomationChecks: ReturnType<typeof createWorkflowActorConsentPortV1> & Required<Pick<ActionAutomationPortV1, 'wait' | 'cancel'>>;
    openOwnActionTriggers: ReturnType<typeof createAccountWorkflowTriggerActions>['openOwnActionTriggers'];
    prepareTriggerMutation: NonNullable<WorkflowActionExecute['prepareTriggerMutation']>;
    checkRetryApproval: NonNullable<WorkflowActionExecute['checkRetryApproval']>;
    /** The start's effective target, including a Project inherited from the origin Session. */
    resolveStartContext: (args: WorkflowActionExecuteArgs<'workflow.run.start'>) =>
        Promise<WorkflowActionExecuteArgs['context'] | ActionExecuteFailure>;
    /** Turns off every Workflow this Account signed for a Broker, once the Account no longer allows that. */
    turnOffPrivateProvisionWorkflows: (signal?: AbortSignal) => Promise<void>;
}>;

type UiWorkflowActionInput = Readonly<{
    account: LazyActionAccountContext;
    workflowTriggerArmingPreset?: WorkflowTriggerArmingPreset;
    newWorkflowTriggerId?: AutomationTriggerId;
    readAdmittedSettings?: () => Awaited<ReturnType<LazyActionAccountContext['readSettings']>>;
    transport?: AccountActionTransport;
    listContributedActionDefinitions?: ActionExecutorDeps['listContributedActionDefinitions'];
    /** The ordinary Session start's own default Agent on this Machine. */
    resolveDefaultAgentTarget?: (machineId: string) => Promise<AgentExecutionTargetV1 | undefined>;
    homeDomainAction?: NonNullable<ActionExecutorDeps['homeDomainAction']>;
}>;

export function deferUiWorkflowActionAutomationChecks(
    read: () => UiWorkflowAction['actionAutomationChecks'],
): UiWorkflowAction['actionAutomationChecks'] {
    return {
        prepareMatching: (...args) => read().prepareMatching(...args),
        resolveConsent: (...args) => read().resolveConsent(...args),
        allowConsent: args => read().allowConsent(args),
        wait: args => read().wait(args),
        cancel: args => read().cancel(args),
    };
}

export function createUiWorkflowAction(params: UiWorkflowActionInput): UiWorkflowAction {
    // An ordinary Action may never select a Workflow or an automatic check.
    // Prepare their shared owner on first demand using this invocation's Account.
    let bound: UiWorkflowAction | undefined;
    const read = () => bound ??= buildUiWorkflowAction(params);
    const execute = (args: WorkflowActionExecuteArgs, confirmation?: WorkflowStartConfirmation) =>
        confirmation ? read()(args, confirmation) : read()(args);
    const actionAutomationChecks = deferUiWorkflowActionAutomationChecks(() => read().actionAutomationChecks);
    const prepareTriggerMutation: UiWorkflowAction['prepareTriggerMutation'] = args => read().prepareTriggerMutation(args);
    const checkRetryApproval: UiWorkflowAction['checkRetryApproval'] = args => read().checkRetryApproval(args);
    const resolveStartContext: UiWorkflowAction['resolveStartContext'] = args => read().resolveStartContext(args);
    const openOwnActionTriggers: UiWorkflowAction['openOwnActionTriggers'] = references => read().openOwnActionTriggers(references);
    const turnOffPrivateProvisionWorkflows: UiWorkflowAction['turnOffPrivateProvisionWorkflows'] = signal => read().turnOffPrivateProvisionWorkflows(signal);
    return Object.assign(execute, { actionAutomationChecks, openOwnActionTriggers, prepareTriggerMutation, checkRetryApproval, resolveStartContext, turnOffPrivateProvisionWorkflows });
}

function buildUiWorkflowAction(params: UiWorkflowActionInput): UiWorkflowAction {
    const account = params.account;
    const ordinaryAccountCredential = account.credentialAuthorityKind === 'account' || account.credentialAuthorityKind === 'terminal';
    const executeRelay = createUiAccountAction(params);
    const resolveOriginSessionProject = async ({ context, input, signal }: WorkflowActionExecuteArgs<'workflow.run.start'>) => {
        // Signed invocations, approved replays, Discussion starts and Run-again have their own placement.
        if (context.externalActionExecutionAuthorization || context.externalActionCredential || context.rpcSessionAuthorization
            || context.presentUserConfirmation || context.presentUserApproval || context.approvedActionReplay
            || input.origin || (input.source.kind === 'inline' && input.source.replay)) return undefined;
        const sessionId = context.defaultSessionId?.trim();
        if (!sessionId || (context.actionCaller?.kind === 'session' && context.actionCaller.sessionId !== sessionId)) return undefined;
        const requestSignal = signal ?? context.signal;
        const opened = await withActionAccountRequestSignal(account, requestSignal, signal =>
            runWithServerRequestAuthorityForServerAccountScope({
                scope: account.accountLifetime.scope, activeRequest: account.request,
            }, authority => readSessionSnapshotForAuthority({ authority, sessionId, signal,
                includeTurns: false, isCurrent: account.accountLifetime.isCurrent })))
            .catch(error => { if (error instanceof SessionSnapshotReadError) return null; throw error; });
        account.assertCurrent();
        throwIfAborted(requestSignal);
        const metadata = opened ? readSessionOwnerMetadataView(opened.session) : null;
        const machineId = resolveSessionMachineId(metadata);
        if (!machineId) return undefined;
        const directory = resolveSessionWorkspaceRootForMachine({ metadata, machineId, candidatePath: metadata?.path?.trim() ?? '' }).machinePath;
        return directory ? { machineId, directory } : undefined;
    };
    const sealKeptWorkflow = async ({ id: machineId, access }: MachinePublishedRowV1,
        { installationId, installationXWingPublicKey }: NonNullable<Awaited<ReturnType<typeof loadMachineRowRecipientV1>>>,
        readKeptWorkflow: NonNullable<NonNullable<Parameters<typeof deliverRequesterCustody>[1]>['readKeptWorkflow']>) => {
        const homeId = account.serverIdentityId;
        if (!homeId || !access) targetUnavailable();
        const { readKeptWorkflowSignInsInContext } = await import('@/sync/ops/connectedAccounts/lendConnectedAccounts');
        const readSessionKey = async (sessionId: string): Promise<Uint8Array | null> => {
            const [named] = await runWithServerRequestAuthorityForServerAccountScope({ scope: account.accountLifetime.scope, activeRequest: account.request },
                authority => readOwnSessionKeysOnMachine({ authority, sessionIds: [sessionId], machineId,
                    signal: account.invocationSignal, assertCurrent: account.assertCurrent }));
            return named?.dataKey ?? null;
        };
        const [start, settings, census, encryption] = await Promise.all([
            readKeptWorkflow({ accountId: access.custodian.accountId, installationId, installationXWingPublicKey },
                start => readKeptWorkflowSignInsInContext(account, start,
                    { machineId, custodianAccountId: access.custodian.accountId }, account.invocationSignal), readSessionKey), account.readSettings(),
            runStorage.execute({ operation: 'run-key.census', runId: randomUUID(), sourceArtifactId: null, visibleTeamId: null },
                { signal: account.invocationSignal }),
            resolveEncryption(account.invocationSignal),
        ]);
        account.assertCurrent();
        const contentRoot = isAvailableE2eeAutomationAccountEncryptionV1(encryption) ? encryption.material.material.contentRoot : undefined;
        if (!contentRoot) throw Object.assign(new Error('content_unavailable'), { code: 'content_unavailable' });
        return await sealKeptWorkflowStartV1({ start, settings, contentRoot, runKeyCensus: WorkflowRunRecipientCensusResponseV1Schema.parse(census),
            computer: { homeId, accountId: account.accountId, machineId, installationId, installationXWingPublicKey },
            armingGrantId: randomUUID(), randomBytes: getRandomBytes });
    };
    // Account authoring stays local. Only shared targets need the existing
    // private installation channel to retain the requester's own sign-in.
    const deliverRequesterCustody: NonNullable<WorkflowAccountRunActionDeps['workflowRequesterCustody']>['retain'] = async (input, options) => {
        const readKeptWorkflow = options?.readKeptWorkflow;
        account.assertCurrent();
        const readTransport = account.readTransport;
        if (!readTransport) targetUnavailable();
        const machine = (await readMachineRows({ readTransport, projection: MACHINE_PREPARED_BIRTH_PROJECTION_V1,
            machineIds: [input.machineId], includeAccessClass: true, signal: account.invocationSignal })).get(input.machineId);
        account.assertCurrent();
        const custodyAccess = await requireMachineRequesterCustodyAccessV1({ requesterAccountId: account.accountId, machine,
            // For a schedule the person's own device seals the Workflow it runs beside their sign-in, never an Account key.
            scopedStart: readKeptWorkflow !== undefined,
            accountEncryptionMode: () => account.resolveAccountMode(account.invocationSignal) });
        if (custodyAccess === 'local') return;
        if (custodyAccess === 'unavailable' || !machine) targetUnavailable();
        const recipient = await loadMachineRowRecipientV1(machine);
        account.assertCurrent();
        if (!recipient) targetUnavailable();
        const accountMode = await account.resolveAccountMode(account.invocationSignal);
        const seal = prepareInstalledRequestSealerV1({ ...recipient, machineId: input.machineId, randomBytes: getRandomBytes,
            executorKeyPin: accountMode === 'e2ee' ? readOpenedExecutorKeyPin(account, input.machineId) : undefined });
        const requesterBootstrap = await prepareRequesterSessionForSpawn(account, input.machineId, account.invocationSignal);
        const armedWorkflow = readKeptWorkflow && accountMode === 'e2ee'
            ? await sealKeptWorkflow(machine, recipient, readKeptWorkflow) : undefined;
        const payload = seal({
            kind: 'requester_session_bootstrap_v1', scope: 'workflow_trigger',
            input: { executionTarget: { serverId: account.serverId, machineId: input.machineId },
                scopeId: input.scopeId, ...(input.automationId ? { automationId: input.automationId } : {}), operation: 'retain' }, requesterBootstrap,
            ...(armedWorkflow ? { armedWorkflow } : {}),
        });
        const response = await machineRpcWithServerScope<unknown, typeof payload>({
            machineId: input.machineId, serverId: account.serverId, accountId: account.accountId,
            method: RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY, payload, requireEncryptedPayload: true,
            signal: account.invocationSignal, operationTimeoutMs: null,
        });
        account.assertCurrent();
        const refusal = ActionExecuteFailureSchema.safeParse(response);
        if (refusal.success) throw createActionExecuteFailureError(refusal.data);
        if (!response || typeof response !== 'object' || !('ok' in response) || response.ok !== true) targetUnavailable();
    };
    const workflowRequesterCustody: NonNullable<WorkflowAccountRunActionDeps['workflowRequesterCustody']> = {
        retain: deliverRequesterCustody,
        // The receiving daemon retires custody from Account changes and reconnect reconciliation.
        retire: async () => {},
    };
    const resolveSession = createUiTriggerSessionResolver(account);
    const invokePullRequestBinding = async (
        input: Extract<SessionPullRequestBindingInputV1, { kind: 'attach' | 'removeTrigger' }> & Readonly<{ sessionId: string }>,
        caller: Parameters<typeof resolveSession>[1],
    ) => {
        if (!caller) targetUnavailable();
        const { project } = await resolveSession(input.sessionId, caller);
        const result = await executeRelay({
            actionId: 'action.invoke',
            input: { action: { pluginId: 'happier.channels', localId: SESSION_PULL_REQUEST_BINDING_ACTION_ID_V1 },
                input: SessionPullRequestBindingInputV1Schema.parse(input) },
            context: { ...caller, serverId: account.serverId, runtimeAccountId: account.accountId,
                defaultSessionId: input.sessionId, externalActionTarget: { kind: 'machine', machineId: project.machineId } },
            ...(caller.signal ? { signal: caller.signal } : {}),
        });
        const failure = ActionExecuteFailureSchema.safeParse(result);
        if (failure.success) throw createActionExecuteFailureError(failure.data);
        const parsed = SessionPullRequestBindingResultV1Schema.safeParse(result);
        if (!parsed.success) targetUnavailable();
        return parsed.data;
    };
    const current = async <T>(operation: () => Promise<T>): Promise<T> => {
        account.assertCurrent();
        const result = await operation();
        account.assertCurrent();
        return result;
    };
    // Trigger sets are Account-persisted Automations: the captured Home's HTTP
    // owner serves them with no Machine reachable (03 §3.1).
    const automations: WorkflowTriggerAutomationOperations = {
        list: (input) => current(() => listAutomationDefinitions(account.credentials, input, account)),
        listDetails: (input) => current(async () => {
            if (isUnfilteredAccountDetailCensusRequest(input)
                && areServerAccountScopesEqual(account.accountLifetime.scope, getActiveServerAccountScope())) {
                const completeCensus = await sync.ensureCompleteFocusedAutomationDetails(account.accountLifetime, {
                    signal: account.invocationSignal,
                });
                if (completeCensus !== null) return { automations: [...completeCensus], nextCursor: null };
            }
            return listAutomationDefinitionDetails(account.credentials, input, account, { hostedWorkflowSite: true });
        }),
        readTriggerEventDeclarations: (input) => current(() => readAutomationTriggerEventDeclarations(account.credentials, input, account)),
        get: (automationId, options) => current(async () => {
            try {
                return await getAutomationDefinition(account.credentials, automationId, account, { ...options, hostedWorkflowSite: true });
            } catch (error) {
                if (error instanceof AutomationApiError && error.status === 404) return null;
                throw error;
            }
        }),
        create: (input) => current(() => createAutomationDefinition(account.credentials, input, account, { hostedWorkflowSite: true })),
        reconcile: async (automationId, input, previous, _beforeWrite, signal) => {
            if (previous?.hostedDataViewArtifactId) {
                await disarmHostedDataViewTriggers(previous, triggerId => !input.enabled
                    || input.removedTriggers.some(trigger => trigger.triggerId === triggerId)
                    || input.triggers.some(trigger => trigger.kind === 'existing' && trigger.triggerId === triggerId && trigger.enabled === false),
                { accountLifetime: account.accountLifetime, signal: signal ?? account.invocationSignal });
            }
            const detail = await current(() => reconcileAutomationDefinition(account.credentials, automationId, input, account, { hostedWorkflowSite: true }));
            if (areServerAccountScopesEqual(account.accountLifetime.scope, getActiveServerAccountScope())) {
                storage.getState().applyAutomationDefinitionDetail(detail, { replaceEqualRevision: true });
            }
            return detail;
        },
        delete: async (automationId, previous, signal) => {
            if (previous?.hostedDataViewArtifactId) {
                await disarmHostedDataViewTriggers(previous, () => true,
                    { accountLifetime: account.accountLifetime, signal: signal ?? account.invocationSignal });
            }
            return current(() => deleteAutomationDefinition(account.credentials, automationId, account));
        },
        runNow: (automationId, options, caller) => current(() => runAutomationDefinitionNow(account.credentials, automationId, account,
            resolveHostStampedAuthority(caller ?? {}) === 'present_user' ? options : { ...options, authorityCeiling: 'account_automation' })),
    };
    const prefetchedWorkflowArtifacts = new Map<string, PromiseSettledResult<Awaited<ReturnType<typeof account.workflowArtifacts.read>>>>();
    const workflowArtifactStore: typeof account.workflowArtifacts = {
        ...account.workflowArtifacts,
        read: async (artifactId, options) => {
            const hit = prefetchedWorkflowArtifacts.get(artifactId);
            if (hit) {
                prefetchedWorkflowArtifacts.delete(artifactId);
                if (hit.status === 'fulfilled') return hit.value;
                throw hit.reason;
            }
            return await account.workflowArtifacts.read(artifactId, options);
        },
    };
    const definitions = createWorkflowDefinitionActions({
        artifactStore: {
            ...workflowArtifactStore,
            readPublicLinkResource: (id, signal) => account.readArtifactPublicLinkResource(id, signal, { prepareRecipientKeys: false }),
            readListScope: () => ({ accountId: account.accountId, homeId: account.serverIdentityId ?? account.serverId }),
        },
        readWorkflowTriggerSummaries: (definitionIds) => triggers.readWorkflowSummaries(definitionIds),
        readWorkflowTriggerEvents: (input) => triggers.readWorkflowTriggerEvents(input),
        encodeListCursor: account.encodeArtifactListCursor,
        readPluginWorkflows: async (workflow, signal) => {
            account.assertCurrent();
            const machineId = resolveUiAccountActionFallbackMachineId(account);
            if (!machineId) return [];
            if (workflow !== undefined) {
                const source = await readMachineWorkflowPluginSource({ machineId, serverId: account.serverId,
                    accountId: account.accountId, workflow, signal });
                account.assertCurrent();
                return source ? [source] : [];
            }
            const entry = await loadDaemonMergedProjectionCacheEntry({ machineId, serverId: account.serverId,
                accountLifetime: account.accountLifetime, reuseFreshReady: true, sections: ['familiesById.workflows'] });
            account.assertCurrent();
            // A computer that lists no plugin Workflows has none. A failed read is not that answer: the plugin
            // page fails, so its reader keeps the last rows and offers Retry. Saved Workflows are their own page.
            if (entry?.kind === 'unsupported') return [];
            if (entry?.kind !== 'ready') return targetUnavailable();
            const readText = createPluginLocalizedTextResolver({ projection: null });
            return Object.values(entry.inputs.pluginProjectionV2?.familiesById.workflows?.entriesById ?? {}).flatMap((workflow) =>
                workflow.pluginId ? [projectWorkflowPluginSourceV1({ pluginId: workflow.pluginId,
                    pluginVersion: workflow.pluginVersion, definition: workflow.definition }, readText)] : []);
        },
        removeWorkflowTriggers: (definitionId, caller) => triggers.removeForWorkflow(definitionId, caller),
        saveWorkflowSchedule: (input, caller) => triggers.saveWorkflowSchedule(input, caller),
        assertDefinitionWriteAllowed: (_definition, _context, caller) => {
            // Other callers retain the canonical host authorization/materializer.
            if (caller?.authority !== 'present_user') {
                throw Object.assign(new Error('run_access_denied'), { code: 'run_access_denied' });
            }
        },
    });
    const readExactEncryptionCurrentness = (signal?: AbortSignal) =>
        fetchAccountEncryptionCurrentness(account.credentials, { request: account.request, signal });
    const resolveEncryption = async (signal?: AbortSignal, read = readExactEncryptionCurrentness) => {
        account.assertCurrent();
        const currentnessSignal = signal ?? new AbortController().signal;
        const currentness = read(currentnessSignal);
        let readPredecessorHistory: ReadAccountScopedPredecessorHistory | undefined;
        const resolved = await resolveValidatedAutomationAccountEncryptionV1({
            signal: currentnessSignal,
            resolveAccountEncryptionCurrentness: () => currentness,
            resolveAccountEncryptionMaterial: async () => {
                const observed = await currentness;
                const fingerprint = observed.rotatedContentKeyFingerprint;
                if (!fingerprint) return deriveAccountScopedCryptoMaterialSnapshot(account.credentials, account.serverId, true);
                const encryption = await resolveScopedAccountEncryption({ serverId: account.serverId, serverUrl: account.endpointUrl,
                    credentials: account.credentials, observedIdentity: projectAccountEncryptionIdentity(observed) });
                if (!encryption) return null;
                const contentRoot = await encryption.borrowAdmittedRotatedContentRoot(fingerprint);
                if (!contentRoot) return null;
                if (ordinaryAccountCredential && !account.prepareRequest) {
                    readPredecessorHistory = () => withActionAccountRequestSignal(account, signal, historySignal => {
                        account.assertCurrent();
                        return encryption.readAdmittedAccountResealHistory(fingerprint, historySignal);
                    });
                }
                return createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
                    material: { type: 'contentRoot', contentRoot } });
            },
        });
        account.assertCurrent();
        if (resolved.kind === 'unavailable' && 'cause' in resolved && isExplicitlyRetryableError(resolved.cause)) throw resolved.cause;
        if (resolved.kind !== 'available') {
            throw Object.assign(new Error('content_unavailable'), { code: 'content_unavailable' });
        }
        return isAvailableE2eeAutomationAccountEncryptionV1(resolved) && readPredecessorHistory
            ? { ...resolved, readPredecessorHistory } : resolved;
    };
    const runStorage = createWorkflowRunAccountStorage(account);
    const readRunSummary = async (runId: string, signal?: AbortSignal) => {
        const stored = await runStorage.execute({ operation: 'get', runId }, signal ? { signal } : undefined);
        const run = WorkflowRunSummaryV1Schema.safeParse(stored && typeof stored === 'object' && 'run' in stored ? stored.run : undefined);
        if (!run.success || run.data.id !== runId) targetUnavailable();
        account.assertCurrent();
        return run.data;
    };
    const prefetchedRunGets = new WeakMap<AbortSignal, Promise<unknown>>();
    const runs = createWorkflowAccountRunActionOwner({
        definitions,
        signWorkflowActionApproval: async (message, signal) => {
            throwIfAborted(signal);
            return await withInstalledAccountRecoverySigningSeed({
                homeId: account.serverIdentityId ?? undefined, accountId: account.accountId, credentials: account.credentials,
                isCurrent: () => account.accountLifetime.isCurrent() && !signal?.aborted,
            }, async seed => encodeBase64(await signAccountMlDsa65(message, seed, getRandomBytes), 'base64url'));
        },
        storage: {
            ...runStorage,
            execute: async (operation, options) => {
                if (operation.operation === 'get' && !operation.prepareAdmission && options?.signal) {
                    const cachedGet = prefetchedRunGets.get(options.signal);
                    if (cachedGet) return await cachedGet;
                }
                return await runStorage.execute(operation, options);
            },
            observeChanges: (runId, onChange, onError, options) => {
                account.assertCurrent();
                const unsubscribe = subscribeVisibleWorkflowRunListInvalidation({
                    lifetime: account.accountLifetime, runId,
                    isVisibleWindowLoaded: () => true,
                    invalidate: ({ summaryTargets, attentionUnchanged }) => {
                        if (options?.suppressProgressOnly && summaryTargets?.length === 0 && attentionUnchanged) return;
                        onChange();
                    },
                });
                const retirement = account.accountLifetime.onRetire(() => onError(new Error('action_account_scope_changed')));
                return { dispose: () => { retirement.dispose(); unsubscribe(); } };
            },
        },
        assertCurrent: account.assertCurrent,
        resolveAccountId: async () => { account.assertCurrent(); return account.accountId; },
        resolveSubjectServerId: async () => { account.assertCurrent(); return account.serverIdentityId ?? null; },
        resolveEncryption,
        resolveReadEncryption: async signal => {
            throwIfAborted(signal);
            const current = await resolveEncryption(signal, account.readBorrowedAccountEncryptionCurrentness)
                .finally(() => throwIfAborted(signal));
            return isAvailableE2eeAutomationAccountEncryptionV1(current)
                ? { witness: { mode: 'e2ee' }, material: current.material, readPredecessorHistory: current.readPredecessorHistory }
                : { witness: { mode: 'plain' } };
        },
        normalizeAbsolutePath: resolveAbsolutePath,
        sessionRead: createUiSessionRead(account),
        sessionList: async (input) => {
            account.assertCurrent();
            const result = await listSessionsForVoiceTool({ ...input, serverId: input.serverId ?? account.serverId });
            account.assertCurrent();
            return result;
        },
        randomBytes: getRandomBytes,
    });
    const turnOffPrivateProvisionWorkflows = (signal?: AbortSignal) => triggers.turnOffPrivateProvisionWorkflows(signal ? { signal } : undefined);
    const renewsTrigger = params.workflowTriggerArmingPreset !== undefined && 'renewal' in params.workflowTriggerArmingPreset;
    const triggers: ReturnType<typeof createAccountWorkflowTriggerActions> = createAccountWorkflowTriggerActions({
        preparePrivateGscSchedule: async ({ cloudGrowth, automationId, triggerId, triggerRevision, schedule, enrollment: suppliedEnrollment }, signal) => {
            account.assertCurrent();
            signal?.throwIfAborted();
            const unavailable = () => Object.assign(new Error('broker_signer_unavailable'), { code: 'broker_signer_unavailable' });
            if (Platform.OS === 'web') throw unavailable();
            const [{ Modal }, { t }, { PrivateGscOAuthEnrollmentSchema }, { writeHostedSearchConsoleConsent }] = await Promise.all([
                import('@/modal'), import('@/text'), import('@happier-dev/protocol/growth/privateGscOAuth'),
                import('@/sync/domains/workflows/hostedSearchConsoleBroker'),
            ]);
            account.assertCurrent();
            signal?.throwIfAborted();
            let raw: unknown = suppliedEnrollment;
            if (!raw) {
                const packageText = await Modal.prompt(t('projects.deployments.platformLink.brokerPilot.package'),
                    t('projects.deployments.platformLink.brokerPilot.packageBody'),
                    { inputType: 'secure-text', confirmText: t('projects.deployments.platformLink.brokerPilot.usePackage') });
                account.assertCurrent();
                signal?.throwIfAborted();
                if (packageText === null) throw unavailable();
                try { raw = JSON.parse(packageText); } catch { throw unavailable(); }
            }
            const enrollment = PrivateGscOAuthEnrollmentSchema.safeParse(raw);
            if (!enrollment.success || enrollment.data.binding.homeId !== account.serverIdentityId
                || enrollment.data.binding.accountId !== account.accountId
                || enrollment.data.binding.projectId !== cloudGrowth.siteId
                || enrollment.data.property !== cloudGrowth.gscProperty
                || enrollment.data.connectedAccountId !== cloudGrowth.connectedAccountId
                || enrollment.data.binding.resourceId !== cloudGrowth.secret.resourceId
                || enrollment.data.binding.resourceRevision !== cloudGrowth.secret.revision) throw unavailable();
            const consent = await writeHostedSearchConsoleConsent(account, enrollment.data, {
                operation: 'gsc.arm', startsAt: Date.now() + schedule.everyMs, schedule,
                property: cloudGrowth.gscProperty, connectedAccountId: cloudGrowth.connectedAccountId,
                siteId: cloudGrowth.siteId, automationId, triggerId, triggerRevision }, signal);
            if (!('startsAt' in consent)) {
                throw Object.assign(new Error('broker_operation_outcome_uncertain'), { code: 'broker_operation_outcome_uncertain' });
            }
            return { startsAt: consent.startsAt, enrollment: enrollment.data };
        },
        withdrawPrivateGscSchedule: async ({ enrollment, ...scope }, signal) => {
            const { writeHostedSearchConsoleConsent } = await import('@/sync/domains/workflows/hostedSearchConsoleBroker');
            await writeHostedSearchConsoleConsent(account, enrollment, { operation: 'gsc.disarm', ...scope }, signal);
        },
        withdrawPrivateGscAccess: async (enrollment, signal) => {
            const { writeHostedSearchConsoleConsent } = await import('@/sync/domains/workflows/hostedSearchConsoleBroker');
            const result = await writeHostedSearchConsoleConsent(account, enrollment, { operation: 'gsc.withdraw' }, signal);
            // The broker forgot the access, but Google did not confirm the revocation.
            if ('cleanup' in result && result.cleanup) throw new Error(result.cleanup);
        },
        registerPrivateProvisionArm: (arm, signal) => registerProvisionArm(account, arm, signal),
        withdrawPrivateProvisionArm: (arm, signal) => withdrawProvisionArm(account, arm, signal),
        ...(renewsTrigger ? { automaticRenewal: { accountId: account.accountId } } : {}),
        readActionsSettings: async () => (await account.readSettings()).actionsSettingsV1,
        readProviderConnections: async () => (await import('@/sync/api/account/apiProviderCatalog'))
            .readProviderCatalogInContext(account, account.invocationSignal),
        readRequesterRoles: (roleIds, signal) => readUiRequesterRoles(account, signal ?? account.invocationSignal, roleIds),
        listContributedActionDefinitions: async (selection, caller, placement) => {
            const machineId = placement?.machineId
                ?? (caller?.externalActionTarget?.kind === 'machine' ? caller.externalActionTarget.machineId : undefined);
            if (!machineId) return await params.listContributedActionDefinitions?.(selection) ?? [];
            const identity = parseQualifiedPluginActionId(selection.id);
            if (!identity) return [];
            account.assertCurrent();
            const inputs = await loadDaemonMergedProjectionInputs({
                machineId, serverId: account.serverId, accountLifetime: account.accountLifetime,
                signal: caller?.signal ?? account.invocationSignal, sections: mountedPluginUiSections(identity.pluginId),
            });
            account.assertCurrent();
            const projection = inputs?.pluginUiProjection;
            if (!projection) return [];
            const action = createPluginUiProjectedActionResolver(projection.actionsById)(identity);
            return action && isPluginProjectedActionExecutable(action) ? [projectedActionToDefinition(action, projection)] : [];
        },
        workflowRequesterCustody,
        prepareArm: createUiWorkflowTriggerPrepareArm({ account, runStorage, observedPreset: params.workflowTriggerArmingPreset,
            readArmedRunContentRoot: async signal => {
                const current = await resolveEncryption(signal);
                return isAvailableE2eeAutomationAccountEncryptionV1(current) ? current.material.material.contentRoot : undefined;
            }, prepareBrokerArm: async (input, signal) => {
            if (Platform.OS === 'web' || input.armingCustody !== 'hosted' || !input.presetTarget || !input.scheduled
                || input.presetTarget.homeId !== account.serverIdentityId) return null;
            const { homeId, presetId } = input.presetTarget;
            const { triggerId, trigger, withdrawalPublicKey } = input.scheduled;
            const result = await createMachinePresetActionClient(account).execute('machines.presets.get', { homeId, id: presetId }, { signal });
            account.assertCurrent();
            if (result.kind !== 'found') throw Object.assign(new Error(result.code), { code: result.code });
            const { preset } = result;
            if (preset.id !== presetId || preset.homeId !== homeId || preset.owner.kind !== 'account'
                || preset.owner.accountId !== account.accountId || preset.controller || preset.controllerPoolId
                || preset.contentEncryptionMode !== 'e2ee' || preset.archivedAt !== undefined) return null;
            const recipientProjection = selectAdmittedMachinePresetReadProjectionV1(preset, account.accountId);
            if (typeof recipientProjection === 'string') return null;

            const serverProfile = getServerProfileById(account.serverId);
            const home = serverProfile && buildHomeConnectionDescriptorForProfile(serverProfile);
            // The new computer finds this Home by the address the Home publishes. Without one it could never report back.
            if (!home) throw Object.assign(new Error('home_not_guest_reachable'), { code: 'home_not_guest_reachable' });
            const broker = await readTrustedProvisionBroker(account, signal);
            if (!broker) {
                await setHostedWorkflowCustody(account, { enabled: false }, turnOffPrivateProvisionWorkflows, signal);
                throw Object.assign(new Error('automation_broker_changed'), { code: 'automation_broker_changed' });
            }
            const { prepareHostedWorkflowAutomationArmV1 } = await import('@/sync/ops/machines/managedMachinePresetCustody');
            account.assertCurrent();
            signal?.throwIfAborted();

            const [current, owner, settings] = await Promise.all([
                resolveEncryption(signal),
                readAccountResourceSealRecipient({ request: account.request, accountId: account.accountId, homeId, signal,
                    assertCurrent: account.assertCurrent,
                    readLocalXWingPublicKey: async () => (await account.resolveAccountEncryption(signal)).encryption?.readOwnAccountXWingPublicKey() }),
                account.readSettings(),
            ]);
            if (!isAvailableE2eeAutomationAccountEncryptionV1(current)) return null;
            const contentRoot = current.material.material.contentRoot;
            if (!contentRoot) return null;
            return await prepareHostedWorkflowAutomationArmV1({ account, renewal: renewsTrigger, preset: { ...preset, recipientProjection }, signal,
                material: { accountId: account.accountId, armingGrantId: randomUUID(),
                    contentRoot,
                    definition: { automationId: input.automationId, templateVersion: input.templateVersion,
                        presetTarget: input.presetTarget, content: input.context },
                    workflowCopy: input.workflowCopy,
                    roles: input.roles,
                    settings,
                    runKeyCensus: { ownerAccountId: account.accountId, ownerAccountCurrentness: current.witness,
                        ownerWriteRecipient: { kind: 'other', publicKey: encodeBase64(owner.recipient.publicKey),
                            bindingFingerprint: owner.recipient.bindingFingerprint } },
                }, authoring: { resources: input.resources, privateBroker: { broker, home, triggerId, trigger, withdrawalPublicKey } },
            });
        } }),
        resolveMaterializer: async (target, caller) => {
            const signal = caller.signal ?? account.invocationSignal;
            const readRoleSources = createUiAccountRoleSourceReader(account);
            return createWorkflowMaterializationHostV1({
                serverId: account.serverId, serverIdentityId: account.serverIdentityId,
                isHomeEquivalent: serverId => areServerProfileIdentifiersEquivalent(account.serverId, serverId),
                readAuthorizedSession: (sessionId, signal) => withActionAccountRequestSignal(account, signal, async signal => {
                    const opened = await runWithServerRequestAuthorityForServerAccountScope({
                        scope: account.accountLifetime.scope, activeRequest: account.request,
                    }, authority => readSessionSnapshotForAuthority({ authority, sessionId, signal,
                        includeTurns: false, isCurrent: account.accountLifetime.isCurrent }));
                    account.assertCurrent();
                    const machineId = opened.session ? readSessionOwnerMetadataView(opened.session)?.machineId?.trim() : null;
                    return machineId ? { target: { sessionId }, machineId } : null;
                }),
                callMachineAction: input => withActionAccountRequestSignal(account, input.signal, async signal => {
                    const result = await machineRpcWithServerScope({ machineId: input.machineId,
                        serverId: account.serverId, accountId: account.accountId, method: input.method,
                        payload: input.request, signal, operationTimeoutMs: null });
                    account.assertCurrent();
                    return result;
                }),
                readRoleSelection: (roleId, signal) => readUiWorkflowRoleSelection(account, [roleId], signal, readRoleSources),
                readLaunchProfile: (profileId, signal) => readSelectedProfileCatalogProfileInContext(account, profileId, { signal }),
                ...(params.resolveDefaultAgentTarget ? { readDefaultSessionAgentTarget: machine => params.resolveDefaultAgentTarget!(machine.machineId) } : {}),
                ...(params.homeDomainAction ? { readScheduledRoleManagedDefaults: (project, machine) =>
                    withActionAccountRequestSignal(account, machine.signal, async signal => {
                        const [{ loadWorkspaceManagedSessionDefaultsContextV1 }, { createUiManagedSessionDefaultsContextLoader },
                            { resolveServerProfileScopeIdForIdentifier }] = await Promise.all([
                            import('@happier-dev/protocol/projects/loadManagedSessionDefaultsContextV1'),
                            import('@/sync/api/projects/projectSessionDefaultsActions'),
                            import('@/sync/domains/server/serverProfiles'),
                        ]);
                        return loadWorkspaceManagedSessionDefaultsContextV1({ ...project,
                            serverId: resolveServerProfileScopeIdForIdentifier(account.serverId),
                        }, createUiManagedSessionDefaultsContextLoader(account, params.homeDomainAction!, { ...caller, signal }));
                    }) } : {}),
                readSetupConnectedServiceFacts: async (choices, target, overrides, machine) => {
                    const { readSessionStartConnectedServiceFactsInContext } = await import('./readSessionStartConnectedServiceFacts');
                    return readSessionStartConnectedServiceFactsInContext(account, choices, target, machine,
                        { ...caller, signal: machine.signal }, overrides);
                },
                readAcpCatalog: async signal => (await readAcpCatalogInContext(account, signal)).catalog,
                readWorkflowDefinition: async (ref, signal) => {
                    const source = await resolveWorkflowDefinitionRefV1(formatWorkflowDefinitionRefV1(ref), {
                        readPluginWorkflows: definitions.readPluginWorkflows,
                        readArtifact: (definitionId, signal) => definitions.get({ definitionId, ...(signal ? { signal } : {}) }), signal,
                    });
                    return source ? { ...source, sourceKey: formatWorkflowDefinitionRefV1(ref) } : null;
                },
                readHostActionContract: async (actionId, target) => freezeWorkflowActionContractV1(await readCompleteActionSpecV1({ actionId,
                    ...(target.signal ? { signal: target.signal } : {}), read: async input => {
                        const result = await executeRelay({ actionId: 'action.spec.get', input, context: { ...caller,
                            serverId: account.serverId, runtimeAccountId: account.accountId,
                            externalActionTarget: { kind: 'machine', machineId: target.machineId,
                                project: { machineId: target.machineId, directory: target.directory } } }, signal: target.signal });
                        const failure = ActionExecuteFailureSchema.safeParse(result);
                        if (failure.success) throw Object.assign(new Error(failure.data.error), { code: failure.data.errorCode });
                        return result;
                    } })),
            })({ ...target, ...(signal ? { signal } : {}) });
        },
        sessionRead: createUiSessionRead(account),
        automations,
        deploymentAction: createUiDeploymentActionDeps(account).deploymentAction,
        nativeAccount: { accountId: account.accountId, serverId: account.serverId,
            isCurrent: async () => account.credentialAuthorityKind === 'account' && account.accountLifetime.isCurrent() },
        sessionList: async (input) => {
            account.assertCurrent();
            const result = await listSessionsForVoiceTool({ ...input, serverId: account.serverId });
            account.assertCurrent();
            return result;
        },
        resolveEncryption: () => resolveEncryption(),
        resolveReadEncryption: () => resolveEncryption(undefined, account.readBorrowedAccountEncryptionCurrentness),
        resolveRetainedSession: async (sessionId): Promise<AutomationTemplateRetainedSessionV1 | null> => {
            account.assertCurrent();
            const response = await withActionAccountRequestSignal(account, account.invocationSignal, signal => readSessionByIdHttp({ sessionId, serverId: account.serverId,
                token: account.credentials.token, accessProjectionVersion: 1, readTransport: account.readTransport,
                request: (path, init) => account.request(path, init, { includeAuth: false }),
                signal }));
            account.assertCurrent();
            if (!response.ok) return null;
            const session = parseCompatSessionByIdResponse(response.body)?.session;
            account.assertCurrent();
            if (!session || session.id !== sessionId || (session.encryptionMode !== 'plain' && session.encryptionMode !== 'e2ee')) return null;
            if (session.encryptionMode === 'plain') return { sessionId, encryptionMode: 'plain' };
            const locked = { sessionId, encryptionMode: 'e2ee' as const };
            const credentialKind = readSessionDataKeyCredentialKind(account.credentials);
            if (credentialKind === 'keyless') return locked;
            // Kept keys from after a recovery-key replacement open older content through the Account's history.
            const kept = ordinaryAccountCredential && !account.prepareRequest ? await readKeptRotatedAccountBinding(account.credentials) : null;
            const reader = kept && resolveSessionContentReader(await resolveScopedAccountEncryption({ serverId: account.serverId,
                serverUrl: account.endpointUrl, credentials: account.credentials }), account.serverId);
            const encryption = reader ?? await createEncryptionFromAuthCredentials(account.credentials);
            account.assertCurrent();
            // The Session key here and the template at the caller share one history request.
            const historyRead = reader?.beginSessionRecoveryHistoryRead();
            const lease = kept && reader ? createRecoverySelectedResealHistoryReader(() => withActionAccountRequestSignal(account, account.invocationSignal,
                signal => reader.readAdmittedAccountResealHistory(kept.contentKeyFingerprint, signal, historyRead))) : null;
            const history = lease && { read: lease.read, dispose: () => { lease.dispose(); historyRead?.dispose(); } };
            let handedOver = false;
            try {
                // The Session crypto owner opens this authenticated envelope with no cached-key admission.
                const hydrated = await hydrateSessionDataKeys({
                    plan: createSessionDataKeyHydrationPlan({ sessions: [session], credentialKind, sessionDataKeys: new Map() }),
                    encryption, sessionDataKeys: new Map(), scope: { accountId: account.accountId, serverId: account.serverId,
                        ...(history ? { workClass: 'interactive' as const, recoveryHistory: historyRead } : {}) },
                    shouldContinue: account.accountLifetime.isCurrent,
                });
                account.assertCurrent();
                const state = hydrated.states.get(sessionId);
                if (hydrated.stale || (state !== 'ready' && state !== 'legacy_fallback_ready')) return locked;
                handedOver = true;
                return { ...locked, material: resolveAccountScopedCryptoMaterialFromCredentials(account.credentials, true, true), ...(history ? { history } : {}) };
            } finally {
                if (!handedOver) history?.dispose();
            }
        },
        randomBytes: getRandomBytes,
        newId: randomUUID,
        ...(params.newWorkflowTriggerId ? { newTriggerId: params.newWorkflowTriggerId } : {}),
        resolveWorkflow: async (ref) => {
            const resolved = await resolveWorkflowDefinitionRefV1(ref, {
                readPluginWorkflows: definitions.readPluginWorkflows,
                readArtifact: (definitionId, signal) => definitions.read({ definitionId, ...(signal ? { signal } : {}) }),
            });
            if (!resolved) throw Object.assign(new Error('source_unavailable'), { code: 'source_unavailable' });
            return resolved;
        },
        resolveWorkflows: async (refs) => {
            const uniqueRefs = [...new Set(refs)];
            const artifactIds = [...new Set(uniqueRefs.flatMap(ref => {
                const parsed = parseWorkflowDefinitionRefV1(ref);
                return parsed?.kind === 'artifact' ? [parsed.artifactId] : [];
            }))];
            if (artifactIds.length > 0 && account.workflowArtifacts.readMany) {
                const results = await account.workflowArtifacts.readMany(artifactIds);
                for (let index = 0; index < artifactIds.length; index++) {
                    const settled = results[index];
                    if (settled) prefetchedWorkflowArtifacts.set(artifactIds[index]!, settled);
                }
            }
            try {
                const entries = await Promise.allSettled(uniqueRefs.map(async ref => {
                    const resolved = await resolveWorkflowDefinitionRefV1(ref, {
                        readPluginWorkflows: definitions.readPluginWorkflows,
                        readArtifact: (definitionId, signal) => definitions.get({ definitionId, ...(signal ? { signal } : {}) }),
                    });
                    if (!resolved) throw Object.assign(new Error('source_unavailable'), { code: 'source_unavailable' });
                    return resolved;
                }));
                const resolvedMap = new Map<string, PromiseSettledResult<Awaited<ReturnType<WorkflowTriggerActionsDependencies['resolveWorkflow']>>>>();
                for (let index = 0; index < uniqueRefs.length; index++) {
                    const ref = uniqueRefs[index]!;
                    const entry = entries[index];
                    if (entry) resolvedMap.set(ref, entry);
                }
                return resolvedMap;
            } finally {
                for (const artifactId of artifactIds) prefetchedWorkflowArtifacts.delete(artifactId);
            }
        },
        readWorkflowChildBodyVersions: async (artifactIds, signal) => {
            const headers = await account.readArtifactHeaders(artifactIds, { signal, fresh: true });
            return headers.map(header => header.status === 'fulfilled' && header.value?.isDecrypted ? header.value.bodyVersion : undefined);
        },
        resolveWorkflowTeamIds: async (artifactId) => {
            return listWorkflowRunTeamIdsV1(await account.artifactAccessGrants.list({ artifactId }));
        },
        resolveWorkflowContent: async (workflowId) => {
            const opened = await account.readArtifactContent(workflowId, { includeAssociatedContentOpener: true });
            if (!opened?.openAssociatedContent || !opened.sealAssociatedContent) {
                throw Object.assign(new Error('content_unavailable'), { code: 'content_unavailable' });
            }
            return { revision: opened.revision, openAssociatedContent: opened.openAssociatedContent,
                sealAssociatedContent: opened.sealAssociatedContent };
        },
        resolveSession,
        resolveManagedMachine: async (input, caller) => {
            account.assertCurrent();
            if (input.homeId !== account.serverIdentityId) targetUnavailable();
            const response = await account.request(managedMachineActionEndpointPathV1('machines.managed.get'), {
                method: 'POST', headers: { Authorization: `Bearer ${account.credentials.token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(input), ...(caller?.signal ? { signal: caller.signal } : {}),
            }, { includeAuth: false });
            account.assertCurrent();
            if (!response.ok) targetUnavailable();
            return unwrapManagedMachineReadV1(ManagedGetOutputV1Schema.parse(await response.json()));
        },
        readPresetOwner: async ({ homeId, presetId }, caller) => {
            account.assertCurrent();
            if (homeId !== account.serverIdentityId) targetUnavailable();
            const result = await createMachinePresetActionClient(account).execute('machines.presets.get', { homeId, id: presetId },
                caller?.signal ? { signal: caller.signal } : undefined);
            account.assertCurrent();
            if (result.kind === 'refused') targetUnavailable();
            return result.preset.owner;
        },
        pullRequests: {
            listLinks: async (sessionId, caller) => {
                const result = await current(() => executeDefaultActionInCapturedAccount(account, 'action.invoke', {
                    action: { pluginId: 'happier.channels', localId: SESSION_PULL_REQUEST_LINKS_ACTION_ID_V1 },
                    input: { sessionId },
                }, { ...caller, surface: caller?.surface ?? 'ui', defaultSessionId: sessionId }));
                if (!result.ok) targetUnavailable();
                const links = SessionPullRequestLinksResultV1Schema.safeParse(result.result);
                if (!links.success || links.data.sessionId !== sessionId) targetUnavailable();
                return [...links.data.pullRequestLinks];
            },
            attach: async ({ sessionId, pullRequest, automationId, triggerId, triggerRevision, triggerKind }, caller) => {
                const result = await invokePullRequestBinding({ kind: 'attach', sessionId, pullRequest,
                    target: { automationId, triggerId, triggerRevision, triggerKind, origin: 'automatic' } }, caller);
                if (result.kind !== 'attached') targetUnavailable();
            },
            removeTrigger: async (input, caller) => {
                const result = await invokePullRequestBinding({ kind: 'removeTrigger', ...input }, caller);
                if (result.kind !== 'removed') targetUnavailable();
            },
        },
        resolveRunSource: async (source, caller) => {
            account.assertCurrent();
            if (source.kind === 'workflow_run') {
                // The existing Account storage read authorizes the exact Run;
                // no private opening or lifecycle fact is invented by this adapter.
                const run = await readRunSummary(source.runId, caller?.signal);
                return { terminal: isTerminalAutomationRunStateV3(run.state) };
            } else {
                const result = await executeRelay({ actionId: 'execution.run.get', input: { runId: source.runId },
                    context: { ...caller, surface: caller?.surface ?? 'ui', serverId: account.serverId, runtimeAccountId: account.accountId,
                        ...(source.sessionId ? { defaultSessionId: source.sessionId } : {}),
                        externalActionTarget: { kind: 'machine', machineId: source.machineId } } });
                const failure = ActionExecuteFailureSchema.safeParse(result);
                if (failure.success) throw Object.assign(new Error(failure.data.error), { code: failure.data.errorCode });
                const run = ExecutionRunGetResponseSchema.safeParse(result);
                if (!run.success || run.data.run.runId !== source.runId) targetUnavailable();
                account.assertCurrent();
                return { terminal: isExecutionRunTerminalStatus(run.data.run.status) };
            }
        },
    });
    const isWorkflowFeatureEnabled = async () => {
        const [snapshot, settings] = await Promise.all([
            getServerFeaturesSnapshot({ serverId: account.serverId }),
            params.readAdmittedSettings ? params.readAdmittedSettings() : account.readSettings(),
        ]);
        account.assertCurrent();
        const decision = resolveRuntimeFeatureDecisionFromSnapshot({ featureId: 'workflows', settings, snapshot });
        if (decision?.state === 'unknown' && isServerFeaturesProbeRetryable(snapshot)) {
            throw Object.assign(new Error('storage_unavailable'), { code: 'storage_unavailable' });
        }
        return decision?.state === 'enabled';
    };
    const executeAccount = createWorkflowActionExecutor({ definitions, runs, triggers, isWorkflowFeatureEnabled });
    const unavailable = { ok: false, errorCode: 'content_unavailable', error: 'content_unavailable' } as const;
    const normalizeAccountCallerContext = (context: WorkflowActionExecuteArgs['context']) => {
        try { account.assertCurrent(); } catch { return null; }
        if (!areServerProfileIdentifiersEquivalent(context.serverId, account.serverId)
            || context.runtimeAccountId !== account.accountId) return null;
        return context.serverId === account.serverId ? context : { ...context, serverId: account.serverId };
    };
    const resolveExecutionPlacement = (args: WorkflowActionExecuteArgs) => {
        const restrictedResource = args.context.externalActionTarget && args.context.externalActionTarget.kind !== 'machine';
        const directMachineInvocationGet = args.actionId === 'workflow.run.invocations.get'
            && args.context.externalActionTarget?.kind === 'machine';
        const recoveryRunId = args.actionId === WORKFLOW_RUN_INVOCATIONS_RETRY_ACTION_ID_V1
            || (args.actionId === WORKFLOW_RUN_RESUME_ACTION_ID_V1 && args.input.mode === 'recover') ? args.input.runId : undefined;
        const machineOrHostOperation = args.actionId === WORKFLOW_RUN_START_ACTION_ID_V1
            || recoveryRunId !== undefined
            || directMachineInvocationGet
            || (args.actionId === 'workflow.trigger.run_now' && isWorkflowTriggerAgentCallerV1(args.context))
            || (isWorkflowHostAdmittedChildActionIdV1(args.actionId) && args.context.authority !== 'present_user');
        return { accountOperation: ordinaryAccountCredential && !restrictedResource && !machineOrHostOperation, recoveryRunId, directMachineInvocationGet };
    };
    // The one owner of a start's effective target: an omitted Project comes from the admitted origin
    // Session, resolved before review so the requester review, its confirmation and the relay share it.
    const resolveStartContext = async (args: WorkflowActionExecuteArgs<'workflow.run.start'>):
        Promise<WorkflowActionExecuteArgs['context'] | WorkflowActionFailureV1> => {
        const target = args.context.externalActionTarget;
        if (target && (target.kind !== 'machine' || target.project)) return args.context;
        const project = args.context.workflowStartProject ?? (ordinaryAccountCredential ? await resolveOriginSessionProject(args) : undefined);
        if (!project) return args.context;
        const projected = ExternalActionTargetV1Schema.safeParse({ ...(target ?? { kind: 'machine', machineId: project.machineId }), project });
        if (!projected.success) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
        return { ...args.context, externalActionTarget: projected.data };
    };
    const execute = async (rawArgs: WorkflowActionExecuteArgs,
        confirmation?: WorkflowStartConfirmation): ReturnType<WorkflowActionExecute> => {
        const context = normalizeAccountCallerContext(rawArgs.context);
        if (!context) return unavailable;
        const args = context === rawArgs.context ? rawArgs : { ...rawArgs, context };
        if ('admittedArtifactDeleteRevision' in args && args.admittedArtifactDeleteRevision) return executeAccount(args);
        const restrictedResource = args.context.externalActionTarget && args.context.externalActionTarget.kind !== 'machine';
        const savedOccurrence = args.actionId === 'workflow.trigger.run_now';
        const startingRun = args.actionId === WORKFLOW_RUN_START_ACTION_ID_V1;
        // Prepared recovery publishes executor rows. A present user's trigger
        // reads and writes are Account data served here; any other caller's
        // trigger or definition write consumes the host's agent-start policy
        // and materializer.
        let result: unknown;
        try {
            const { accountOperation, recoveryRunId, directMachineInvocationGet } = resolveExecutionPlacement(args);
            // Account reads are admitted by the Workflow executor; ordinary Machine operations
            // consume the same UI policy before relaying. Scoped credentials keep host admission.
            if (ordinaryAccountCredential && !accountOperation && !await isWorkflowFeatureEnabled()) return unavailable;
            let relayArgs = args;
            if (startingRun) {
                let startContext = await resolveStartContext(args);
                if ('ok' in startContext) return startContext;
                if (confirmation) {
                    startContext = bindPresentUserActionConfirmation(args.actionId, args.input, startContext, confirmation.reviewDigest);
                    if (startContext.presentUserConfirmation && confirmation.requesterDisclosure) startContext = { ...startContext,
                        presentUserConfirmation: { ...startContext.presentUserConfirmation, requesterDisclosure: confirmation.requesterDisclosure,
                            ...(confirmation.agreedWorkflowFiles ? { agreedWorkflowFiles: confirmation.agreedWorkflowFiles } : {}) } };
                }
                if (startContext !== args.context) relayArgs = { ...args, context: startContext };
            }
            if (ordinaryAccountCredential && args.context.externalActionTarget === undefined && recoveryRunId !== undefined) {
                // Recovery belongs to the retained Run's Machine. A reachable Account
                // relay is not a resource target and can fail the Run's target binding.
                const run = await readRunSummary(recoveryRunId, args.signal ?? args.context.signal);
                if (run.machineId === null) targetUnavailable();
                relayArgs = { ...args, context: { ...args.context,
                    externalActionTarget: { kind: 'machine', machineId: run.machineId } } };
            }
            if (ordinaryAccountCredential && !restrictedResource && directMachineInvocationGet) {
                // Target Machine is already known: route directly to the Machine and fall back to Account
                // once only if the Machine is unreachable or returns a failure, avoiding readRunSummary and extra Account reads.
                let directSucceeded = false;
                try {
                    const observed = await executeRelay(relayArgs);
                    if (!ActionExecuteFailureSchema.safeParse(observed).success) {
                        result = observed;
                        directSucceeded = true;
                    }
                } catch (error) {
                    account.assertCurrent();
                    if ((args.signal ?? args.context.signal)?.aborted) throw error;
                }
                if (!directSucceeded) {
                    result = await executeAccount(args);
                }
            } else if (ordinaryAccountCredential && !restrictedResource && args.actionId === 'workflow.run.invocations.get') {
                // Resolve placement from one Account get upfront so interrupted Runs relay directly
                // to their Machine (0 Account invocations.get) and non-interrupted fallback reuses the snapshot.
                const callerSignal = args.signal ?? args.context.signal;
                const routedController = new AbortController();
                if (callerSignal?.aborted) routedController.abort(callerSignal.reason);
                const onCallerAbort = () => routedController.abort(callerSignal?.reason);
                callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
                const routedArgs: WorkflowActionExecuteArgs = {
                    ...args,
                    signal: routedController.signal,
                    context: { ...args.context, signal: routedController.signal },
                };
                const runId = args.input.runId;
                const rawGetPromise = runStorage.execute({ operation: 'get', runId }, { signal: routedController.signal });
                prefetchedRunGets.set(routedController.signal, rawGetPromise);
                try {
                    let run: WorkflowRunSummaryV1 | undefined;
                    try {
                        const stored = await rawGetPromise;
                        const parsed = WorkflowRunSummaryV1Schema.safeParse(
                            stored && typeof stored === 'object' && 'run' in stored ? stored.run : undefined,
                        );
                        if (!parsed.success || parsed.data.id !== runId) targetUnavailable();
                        account.assertCurrent();
                        run = parsed.data;
                    } catch (error) {
                        account.assertCurrent();
                        if (routedController.signal.aborted
                            || (error instanceof AutomationApiError && (error.status === 401 || error.status === 403))) {
                            throw error;
                        }
                        prefetchedRunGets.delete(routedController.signal);
                    }
                    const target = args.context.externalActionTarget;
                    let relaySucceeded = false;
                    if (run?.state === 'interrupted' && run.machineId !== null
                        && (!target || (target.kind === 'machine' && target.machineId === run.machineId))) {
                        try {
                            const observed = await executeRelay({
                                ...args,
                                context: {
                                    ...args.context,
                                    externalActionTarget: { kind: 'machine', machineId: run.machineId },
                                },
                            });
                            if (!ActionExecuteFailureSchema.safeParse(observed).success) {
                                result = observed;
                                relaySucceeded = true;
                            }
                        } catch (error) {
                            account.assertCurrent();
                            if (callerSignal?.aborted) throw error;
                        }
                    }
                    if (!relaySucceeded) {
                        result = await executeAccount(routedArgs);
                    }
                } finally {
                    prefetchedRunGets.delete(routedController.signal);
                    callerSignal?.removeEventListener('abort', onCallerAbort);
                }
            } else {
                result = await (accountOperation
                    ? executeAccount(args) : executeRelay(relayArgs));
            }
        } catch (error) {
            try { account.assertCurrent(); } catch { return unavailable; }
            if (!startingRun) throw error;
            // Only the transport's explicit not-sent witness proves rejection.
            // A missing reply (including timeout) may follow committed admission.
            const code = readRpcRequestDisposition(error) === 'notSent'
                ? 'target_unavailable' : 'workflow_outcome_unresolved';
            return { ok: false, errorCode: code, error: code, failureCause: projectActionFailureCauseV1(error) };
        }
        try { account.assertCurrent(); } catch { return unavailable; }
        if (startingRun) {
            const actionFailure = ActionExecuteFailureSchema.safeParse(result);
            if (actionFailure.success && isActionOutcomeUnknownErrorCodeV1(actionFailure.data.errorCode)) {
                // HTTP issuance can settle as a typed unknown result as well as a
                // thrown transport error. Both retain the reviewed Run admission.
                const { details: _transportDetails, ...failure } = actionFailure.data;
                return { ...failure, errorCode: 'workflow_outcome_unresolved', error: 'workflow_outcome_unresolved' };
            }
            if (result && typeof result === 'object' && !Array.isArray(result)
                && 'ok' in result && (result as { ok?: unknown }).ok === true
                && 'result' in result) {
                const unwrapped = WorkflowActionOutputSchemasV1['workflow.run.start'].safeParse((result as { result: unknown }).result);
                if (unwrapped.success) return unwrapped.data as Awaited<ReturnType<WorkflowActionExecute>>;
            }
        }
        const failure = WorkflowActionFailureV1Schema.safeParse(result);
        if (failure.success) return failure.data;
        if (savedOccurrence) {
            // Project only after the trigger owner has admitted and bound the exact receipt.
            // An addressed Home must not publish private content into another focused Account.
            const receipt = WorkflowActionOutputSchemasV1['workflow.trigger.run_now'].safeParse(result);
            if (receipt.success) {
                if (receipt.data.run.automationId !== args.input.automationId) return unavailable;
                const active = getActiveServerAccountScope();
                if (active?.accountId === account.accountId
                    && areServerProfileIdentifiersEquivalent(active.serverId, account.serverId)) {
                    storage.getState().upsertAutomationRun(receipt.data.run);
                }
                return receipt.data;
            }
            // Pending human approval is not an admission receipt; preserve its existing relay result.
        }
        if (args.actionId === 'workflow.run.cancel') {
            const control = WorkflowActionOutputSchemasV1['workflow.run.cancel'].safeParse(result);
            if (control.success && 'run' in control.data) publishCancelledRun(account, control.data.run);
        }
        return result as Awaited<ReturnType<WorkflowActionExecute>>;
    };
    const actorConsentChecks = createWorkflowActorConsentPortV1({ actions: triggers, accountId: account.accountId,
        resolveProject: async context => {
            const target = context.externalActionTarget;
            const sessionId = target?.kind === 'session' ? target.sessionId
                : context.actionCaller?.kind === 'session' ? context.actionCaller.sessionId : context.defaultSessionId;
            return sessionId ? (await resolveSession(sessionId, context)).project : undefined;
        },
    });
    const actionAutomationChecks: UiWorkflowAction['actionAutomationChecks'] = {
        ...actorConsentChecks,
        allowConsent: async args => {
            const context = normalizeAccountCallerContext(args.context);
            if (!context) throw createActionExecuteFailureError(unavailable);
            return actorConsentChecks.allowConsent({ ...args, context });
        },
        wait: async args => {
            if (!executeAccount.waitAutomaticCheck) targetUnavailable();
            return executeAccount.waitAutomaticCheck(args);
        },
        cancel: async args => {
            if (!executeAccount.cancelAutomaticCheck) targetUnavailable();
            await executeAccount.cancelAutomaticCheck(args);
        },
    };
    return Object.assign(execute, { actionAutomationChecks, openOwnActionTriggers: triggers.openOwnActionTriggers, turnOffPrivateProvisionWorkflows,
        resolveStartContext: async (rawArgs: WorkflowActionExecuteArgs<'workflow.run.start'>) => {
            const context = normalizeAccountCallerContext(rawArgs.context);
            const resolved = context ? await resolveStartContext({ ...rawArgs, context }) : context;
            // Only the target is decided here; the caller's own context passes through otherwise.
            if (!resolved || resolved === context) return rawArgs.context;
            return 'ok' in resolved ? resolved : { ...rawArgs.context, externalActionTarget: resolved.externalActionTarget };
        },
        checkRetryApproval: async (rawArgs: Parameters<UiWorkflowAction['checkRetryApproval']>[0]) => {
            const context = normalizeAccountCallerContext(rawArgs.context);
            if (!context || !ordinaryAccountCredential
                || (context.externalActionTarget && context.externalActionTarget.kind !== 'machine')) return unavailable;
            return executeAccount.checkRetryApproval({ ...rawArgs, context });
        },
        prepareTriggerMutation: async (rawArgs: Parameters<NonNullable<WorkflowActionExecute['prepareTriggerMutation']>>[0]) => {
            const context = normalizeAccountCallerContext(rawArgs.context);
            if (!context) return unavailable;
            // Relayed work is prepared by its receiving executor, which owns that invocation's row.
            if (!resolveExecutionPlacement(rawArgs).accountOperation) return null;
            return executeAccount.prepareTriggerMutation({ ...rawArgs, context });
        },
    });
}

/**
 * A committed cancel reaches readers the same way occurrence controls do: pre-cancel
 * Automation read acquisitions are superseded, and the bounded Run projection that
 * occurrence surfaces read carries the returned lifecycle facts. Approval replay runs
 * through this same owner.
 */
function publishCancelledRun(account: LazyActionAccountContext, run: WorkflowRunSummaryV1): void {
    invalidateAutomationReadAcquisitions(account);
    if (!areServerAccountScopesEqual(account.accountLifetime.scope, getActiveServerAccountScope())) return;
    const stored = storage.getState().workflowRunsById[workflowRunStoreKey(run.id)]?.automation;
    const state = AutomationRunStateV3Schema.safeParse(run.state);
    if (!stored || !state.success || stored.revision >= run.revision) return;
    const finishedAt = run.finishedAt === null ? null : Date.parse(run.finishedAt);
    const updatedAt = Date.parse(run.updatedAt);
    storage.getState().upsertAutomationRun({
        ...stored,
        state: state.data,
        revision: run.revision,
        finishedAt: finishedAt !== null && Number.isFinite(finishedAt) ? finishedAt : stored.finishedAt,
        updatedAt: Number.isFinite(updatedAt) ? Math.max(updatedAt, stored.updatedAt) : stored.updatedAt,
    });
}
