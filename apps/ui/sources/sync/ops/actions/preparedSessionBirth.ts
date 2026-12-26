import { randomBytes } from 'tweetnacl';
import { decodeBase64, encodeBase64 } from '@/encryption/base64';
import { getAgentCore, resolveBundledAgentIdFromContributionIdentity } from '@happier-dev/agents';
import { buildCommittedLaunchMetadata, generateConnectedServiceMaterializationIdentityV1 } from '@happier-dev/agents/session/state/metadataWriters';
import { sealSessionStoredContent } from '@happier-dev/sync-client';
import { buildSessionCreationCorrespondence, buildSessionHostOnboardingInputV1, commitPreparedSessionBirthV1,
    normalizeSessionCreationOrganizationPlacementV1, sessionCreationCorrespondenceMatchesV1,
    SessionInitialAccessEnvelopeHostError, SessionSpawnNewResultV1Schema, type SessionSpawnNewResultV1 } from '@happier-dev/protocol/sessions';
import { createActionExecuteFailureError, parseActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { ActionExecutorDeps, SessionCreationHostContinuationV1, WorkflowActionExecute, WorkflowActionExecuteArgs } from '@happier-dev/protocol/actions/executor/types';
import { readRetainedProviderSessionIdV1 } from '@happier-dev/protocol/runtime';
import { openSessionOwnerMetadataEnvelopeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import { buildSessionSpawnInitialInputLocalIdV1 } from '@happier-dev/protocol/sessions/messages/spawnedFirstTurn';
import type { SessionSpawnNewInitialInputDispositionV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { SessionPendingEnqueueByMachineResponseV1Schema, SessionPendingTemplateOnboardingRequestV1Schema,
    type SessionPendingTemplateOnboardingInputV1 } from '@happier-dev/protocol/sessions/messages/sessionPendingMachineAdmissionV1';
import { serializeSessionInputRequestEqualityIntentV1, SESSION_INPUT_REQUEST_META_KEY,
    SESSION_MESSAGE_PROVENANCE_META_KEY } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { sameStrictJsonValue, StrictJsonValueSchema } from '@happier-dev/protocol/json/strictJsonValue';
import type { MachinePublishedRowV1 } from '@happier-dev/protocol/machines/machineContentKeyTransitionV1';
import { requireMachineRequesterCustodyAccessV1 } from '@happier-dev/protocol/sessions/creation/requesterCustodyAccessV1';
import { readMachineIsolationV1 } from '@happier-dev/protocol/machines/machineIsolationV1';
import { readMachineIsolationSnapshotFromMetadataV1 } from '@happier-dev/protocol/machines/machineIsolationPolicyV1';
import { decodePlainMachineStoredContent } from '@happier-dev/protocol/machines/machineStoredContent';
import { sessionModelSelectionV2TeamBindingIntent } from '@happier-dev/protocol/providers/selection/v2';
import { mergeSessionTeamCredentialBindingIntents, readAuthoredSessionModelSelection } from '@happier-dev/protocol/teams/credentials/sessionBindingIntentV1';
import { resolveManagedAgentSandbox } from '@happier-dev/protocol/teams/managedDefaults';
import { projectUsageSessionMessageTimingV1 } from '@happier-dev/protocol/usage/usageWorkEvidence';
import { buildSessionConfigOptionOverridesFromServerStart } from '@happier-dev/protocol/workflows/workflowSessionAuthoringV1';
import { readDaemonMergedProjectionSummary } from '@/agents/backendCatalog/daemonMergedProjectionCache';
import { readAccountE2eeCustody } from '@/auth/storage/tokenStorage';
import { createSessionCreateOrLoad } from '@/sync/domains/session/hostedSystemSession';
import { ACCOUNT_SCOPED_BLOB_V2_PREFIX } from '@happier-dev/protocol/crypto/accountScopedCipherEnvelope';
import { resolveSessionOwnerContentForWrite } from '@/sync/encryption/sessionDisplayCrypto';
import { resolveAccountScopedCryptoMaterialFromCredentials } from '@/sync/domains/connectedServices/resolveAccountScopedCryptoMaterialFromCredentials';
import { createEnvelopeTransport } from '@/sync/api/session/sessionDataKeyEnvelopeTransport';
import { prepareCurrentSessionDataKeyEnvelopes } from '@/sync/encryption/prepareCurrentSessionDataKeyEnvelopes';
import { readTransferableSessionKey } from '@/sync/encryption/readTransferableSessionDataKey';
import { MACHINE_PREPARED_BIRTH_PROJECTION_V1 } from '@happier-dev/protocol/machines/machineReadBatchV1';
import { readMachineRows } from '@/sync/api/machines/machineRowsApi';
import { readConfirmedOwnExecutorKeyPin, readOpenedExecutorKeyPin } from '@/sync/api/externalActionAccountTransport';
import { loadMachineRowRecipientV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1';
import { resolveRunnerMachineContentKeyTrustV1 } from '@/sync/domains/machines/runnerMachineContentKeyTrust';
import { runWithServerRequestAuthorityForServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import { readSessionSnapshotForAuthority } from '@/sync/runtime/orchestration/serverScopedRpc/readSessionSnapshotForAuthority';
import { resolveScopedMachineTransport } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedRpcPool';
import { throwIfAborted } from '@/utils/runtime/abortSignals';
import { prepareInstalledRequestSealerV1, proveSessionRequesterRequestV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { decodeEncryptedDataKeyEnvelopeV1Base64 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { ENCRYPTED_DATA_KEY_SELF_TAG } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeFormatV1';
import { buildRequesterSessionCreationContext, prepareRequesterAccountCredentials, resolveAccountProofKeys } from './requesterSessionSpawnPreparation';
import { withActionAccountRequestSignal, type LazyActionAccountContext } from './actionAccountContext';

type SpawnArgs = Parameters<NonNullable<ActionExecutorDeps['sessionSpawnNew']>>[0];
type SpawnInput = NonNullable<SpawnArgs['admittedInput']>;

/** The person's own ordinary Actions, for a computer that starts their Session without their sign-in. */
export type UiOrdinarySessionStartV1<TStarted> = Readonly<{
    start(input: SpawnInput): Promise<TStarted>;
    workflowAction(args: Readonly<{ [K in 'workflow.trigger.add' | 'workflow.trigger.list']:
        Omit<WorkflowActionExecuteArgs<K>, 'context' | 'signal'> }['workflow.trigger.add' | 'workflow.trigger.list']>): ReturnType<WorkflowActionExecute>;
}>;

async function resolvePreparedBirthNativeSandbox(
    account: LazyActionAccountContext,
    input: NonNullable<SpawnArgs['admittedInput']>,
    machine: MachinePublishedRowV1,
    { accountMode, encryption }: Awaited<ReturnType<LazyActionAccountContext['resolveAccountEncryption']>>,
    signal?: AbortSignal,
) {
    const explicitAgentSandbox = input.configuration?.nativeSandbox;
    const retainsNativeSandbox = readRetainedProviderSessionIdV1(input.configuration?.providerSessionResume) !== undefined;
    if (explicitAgentSandbox || retainsNativeSandbox || !machine.metadata) return explicitAgentSandbox;
    const stored = machine.metadata;
    return withActionAccountRequestSignal(account, signal, async scopedSignal => {
        const trust = encryption ? await resolveRunnerMachineContentKeyTrustV1({ credentials: account.credentials,
            homeServerIdentityId: account.serverIdentityId, machineId: machine.id }) : null;
        const cryptoScope = { accountId: account.accountId, serverId: account.serverId, signal: scopedSignal,
            shouldContinue: account.accountLifetime.isCurrent };
        const transport = await resolveScopedMachineTransport({ machineId: machine.id, accountId: account.accountId,
            serverId: account.serverId, serverUrl: account.endpointUrl, credentials: account.credentials,
            accountE2eeCustody: readAccountE2eeCustody(account.credentials), expectedAccountMode: accountMode,
            expectedRunnerBinding: trust?.expectedRunnerBinding, trustedMachineKind: trust?.trustedMachineKind,
            observedMachine: machine, signal: scopedSignal,
            ...(encryption ? { encryption,
                decryptEncryptionKey: (value: string) => encryption.decryptEncryptionKey(value, {
                    ...cryptoScope, dataKeyPurpose: 'machine', workClass: 'interactive',
                }) } : {}) });
        let metadata: unknown;
        try {
            if (transport?.mode === 'plain') {
                metadata = decodePlainMachineStoredContent(stored);
            } else if (transport?.mode === 'e2ee' && encryption) {
                const codec = await encryption.openEncryption(transport.dataKey, cryptoScope, transport.context?.isCurrent);
                [metadata] = await codec.decrypt([decodeBase64(stored)], { signal: scopedSignal });
            }
        } catch {
            throwIfAborted(scopedSignal);
            return undefined;
        }
        account.assertCurrent();
        if (transport?.context?.isCurrent() === false) return undefined;
        const machineIsolation = readMachineIsolationV1(metadata);
        if (!machineIsolation) return undefined;
        const snapshot = readMachineIsolationSnapshotFromMetadataV1({ metadata, metadataVersion: machine.metadataVersion });
        if (snapshot.status !== 'ready') return undefined;
        const identity = input.agentTarget.identity;
        const projection = readDaemonMergedProjectionSummary({ machineId: machine.id, serverId: account.serverId });
        const declaration = projection.current && projection.inputs?.agentDeclarationsById
            ? Object.values(projection.inputs.agentDeclarationsById).find(agent =>
                agent.identity?.pluginId === identity.pluginId && agent.identity.localId === identity.localId)
            : undefined;
        const bundledAgentId = resolveBundledAgentIdFromContributionIdentity(identity);
        return resolveManagedAgentSandbox({ machineIsolation, machineIsolationPolicy: snapshot.policy,
            nativeSandboxAvailable: declaration?.capabilities?.nativeSandbox?.off
                ?? (bundledAgentId ? getAgentCore(bundledAgentId).nativeSandbox?.off : undefined) }).value;
    });
}

/**
 * Only the person's own computer takes an encrypted Account's sign-in here, so its key must be confirmed by the binding
 * the Account content root sealed. A device that holds no root keeps the key that computer's content names.
 */
function readPreparedBirthExecutorKeyPin(account: LazyActionAccountContext, accountMode: 'plain' | 'e2ee', machine: MachinePublishedRowV1) {
    if (accountMode === 'plain') return undefined;
    if (machine.access && machine.access.custodian.accountId !== account.accountId) return readOpenedExecutorKeyPin(account, machine.id);
    const confirmed = readConfirmedOwnExecutorKeyPin(account, machine);
    return confirmed === undefined ? readOpenedExecutorKeyPin(account, machine.id) : confirmed;
}

/**
 * Reads live whether this computer takes a start prepared here, and how. The birth decides by it, and a template asks it
 * before it saves the Role and preset the start would use. `scoped` is the Home's answer that this computer gets no
 * sign-in of the person, so the Session starts there the ordinary way.
 */
export async function readUiPreparedBirthTarget(account: LazyActionAccountContext, machineId: string, signal?: AbortSignal) {
    account.assertCurrent();
    const accountEncryption = await account.resolveAccountEncryption(signal);
    const { accountMode } = accountEncryption;
    account.assertCurrent();
    const readTransport = account.readTransport;
    if (!readTransport) return null;
    const machine = (await readMachineRows({ readTransport, projection: MACHINE_PREPARED_BIRTH_PROJECTION_V1, includeAccessClass: true,
        machineIds: [machineId], signal })).get(machineId);
    account.assertCurrent();
    if (!machine) return null;
    const recipient = await loadMachineRowRecipientV1(machine);
    account.assertCurrent();
    if (!recipient) return null;
    if (machine.access?.sessionStart === 'scoped') return 'scoped';
    // The person's own Full Cloud Machine takes the current format once the recovery key was replaced: nothing else
    // opens a new Session key then. Before that its starts keep the format every supported Home accepts for it.
    const ownContentRootTarget = machine.access?.custodian.accountId === account.accountId
        && machine.access?.resourceMode === 'e2ee' && machine.kind === 'persistent' && !machine.deploymentApp
        && (!machine.managedMachineRef || (machine.accessClass === 'full'
            && Boolean(accountEncryption.identity?.rotatedContentKeyFingerprint)));
    const writesSessionSelf = accountMode === 'e2ee'
        && accountEncryption.pqEnrollmentAvailable === true && ownContentRootTarget;
    if (!writesSessionSelf) await requireMachineRequesterCustodyAccessV1({ requesterAccountId: account.accountId, accountEncryptionMode: accountMode, machine });
    return { machine, recipient, accountEncryption, ownContentRootTarget, writesSessionSelf };
}

/** The template's own first words, admitted by the ordinary Pending owner once for this start. */
async function submitHostOnboarding(
    account: LazyActionAccountContext,
    args: Pick<SpawnArgs, 'sessionCreationTag' | 'signal'>,
    hostOnboarding: NonNullable<SessionCreationHostContinuationV1['hostOnboarding']>,
    { accountMode, encryption }: Awaited<ReturnType<LazyActionAccountContext['resolveAccountEncryption']>>,
    session: Readonly<{ sessionId: string; dataEncryptionKey?: string | null }>,
    targetMachineId: string,
    /** Omitted where this computer runs the Session without the person's sign-in. */
    prepareRequesterBootstrap?: () => Promise<NonNullable<SessionPendingTemplateOnboardingInputV1['requesterBootstrap']>>,
): Promise<SessionSpawnNewInitialInputDispositionV1> {
    const onboarding = buildSessionHostOnboardingInputV1(hostOnboarding);
    const record = StrictJsonValueSchema.parse({ role: 'user', content: { type: 'text', text: onboarding.initialInput.text },
        meta: { ...onboarding.meta, source: 'ui', [SESSION_MESSAGE_PROVENANCE_META_KEY]: onboarding.inputAdmission.provenance,
            [SESSION_INPUT_REQUEST_META_KEY]: onboarding.inputAdmission.request } });
    const localId = buildSessionSpawnInitialInputLocalIdV1({ sessionCreationTag: args.sessionCreationTag });
    const usageTimingV1 = projectUsageSessionMessageTimingV1({ sessionId: session.sessionId,
        message: { id: localId, localId, content: record } });
    let sessionEncryption = null;
    if (accountMode === 'e2ee') {
        if (!encryption) throw new Error('Account encryption unavailable');
        const dataKey = session.dataEncryptionKey ? await encryption.decryptEncryptionKey(session.dataEncryptionKey, {
            dataKeyPurpose: 'session', workClass: 'interactive', accountId: account.accountId,
            serverId: account.serverId, signal: args.signal, shouldContinue: account.accountLifetime.isCurrent,
        }) : null;
        if (session.dataEncryptionKey && !dataKey) throw new Error('Session encryption unavailable');
        await encryption.initializeSessions(new Map([[session.sessionId, dataKey]]), {
            serverId: account.serverId, accountId: account.accountId, signal: args.signal,
            shouldContinue: () => account.accountLifetime.isCurrent(),
        });
        sessionEncryption = encryption.getSessionEncryption(session.sessionId);
    }
    const content = await sealSessionStoredContent(accountMode === 'plain'
        ? { mode: 'plain' } : { mode: 'e2ee', encryption: sessionEncryption }, record);
    if (content.status !== 'ready') throw new Error('Session encryption unavailable');
    const requestedAction = { v: 1 as const, kind: 'send_now' as const };
    const requestEqualityEvidenceV1 = sessionEncryption ? { kind: 'e2eeTag' as const,
        tag: sessionEncryption.deriveInputEqualityTagV1(serializeSessionInputRequestEqualityIntentV1({
            requestEnvelope: { v: 1, kind: 'sessionInputRequest', localId, content: { t: 'plain', v: record } }, requestedAction,
        })) } : undefined;
    const requesterBootstrap = await prepareRequesterBootstrap?.();
    account.assertCurrent();
    const body = SessionPendingTemplateOnboardingRequestV1Schema.parse({
        request: { v: 1, sessionId: session.sessionId,
            targetMachineId, localId, content: content.content, usageTimingV1,
            ...(requesterBootstrap ? { requesterBootstrap } : {}),
            requestedAction, ...(requestEqualityEvidenceV1 ? { requestEqualityEvidenceV1 } : {}) } });
    account.assertCurrent();
    try {
        const response = await account.request(`/v2/sessions/${encodeURIComponent(session.sessionId)}/pending/template-onboarding`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: args.signal,
        });
        const rawJson = await response.json().catch(() => null);
        const parsedResponse = SessionPendingEnqueueByMachineResponseV1Schema.safeParse(rawJson);
        if (parsedResponse.success) return parsedResponse.data.result;
        if (!response.ok) {
            const obj = rawJson && typeof rawJson === 'object' ? rawJson as Record<string, unknown> : null;
            const typedCode = typeof obj?.errorCode === 'string' && obj.errorCode.trim()
                ? obj.errorCode.trim()
                : typeof obj?.error === 'string' && obj.error.trim()
                    ? obj.error.trim()
                    : null;
            if (typedCode) return { status: 'outcomeUnknown', localId, code: typedCode };
            throw new Error(`Session input admission failed (${response.status})`);
        }
        return SessionPendingEnqueueByMachineResponseV1Schema.parse(rawJson).result;
    } catch {
        // A lost input response cannot undo the ordinary committed Session birth.
        return { status: 'outcomeUnknown', localId, code: 'session_input_action_execution_failed' };
    }
}

/**
 * A template's Session on a computer that gets no sign-in: the ordinary start, then what only this App can add with the
 * person's own keys. A repeated start finds the same Session and adds only what is still missing.
 */
async function startScopedTemplateSession<TStarted>(
    account: LazyActionAccountContext,
    args: SpawnArgs,
    input: SpawnInput,
    continuation: SessionCreationHostContinuationV1,
    hostOnboarding: NonNullable<SessionCreationHostContinuationV1['hostOnboarding']>,
    ordinary: UiOrdinarySessionStartV1<TStarted>,
): Promise<SessionSpawnNewResultV1 | TStarted> {
    const { initialTriggers = [], ...startInput } = input;
    const answer = await ordinary.start(startInput);
    const started = SessionSpawnNewResultV1Schema.safeParse(answer).data;
    if (started?.type !== 'success') return answer;
    const { sessionId, disposition } = started;
    const lifetimeSession = { sessionId };
    const { initialInput } = await commitPreparedSessionBirthV1({
        commit: async () => {
            const { session, callerDataKeyEnvelope } = await runWithServerRequestAuthorityForServerAccountScope({
                scope: account.accountLifetime.scope, activeRequest: account.request,
                ...(account.prepareRequest ? { prepareRequest: account.prepareRequest } : {}),
            }, authority => readSessionSnapshotForAuthority({ authority, sessionId, includeTurns: false,
                isCurrent: account.accountLifetime.isCurrent }));
            account.assertCurrent();
            if (!session) throw Object.assign(new Error('session_target_unavailable'), { code: 'session_target_unavailable' });
            return { sessionId, disposition, metadataRevision: session.metadataVersion, value: callerDataKeyEnvelope };
        },
        // The computer committed this Session, compared a repeated start and bound itself to it.
        authenticateRejoin: async () => {},
        bindMachine: async () => {},
        beforeLaunch: async birth => {
            await continuation.beforeLaunch(birth);
            if (!initialTriggers.length) return;
            const listed = disposition === 'rejoined'
                ? readWorkflowResult(await ordinary.workflowAction({ actionId: 'workflow.trigger.list', input: { lifetimeSession }, triggerSetsOnly: true })) : undefined;
            const present = listed && 'sets' in listed ? listed.sets : [];
            for (const trigger of initialTriggers) {
                if (present.some(set => 'target' in set && sameStrictJsonValue(set.target, trigger.target))) continue;
                readWorkflowResult(await ordinary.workflowAction({ actionId: 'workflow.trigger.add', input: { ...trigger, lifetimeSession } }));
            }
        },
        submitInitialInput: async birth => submitHostOnboarding(account, args, hostOnboarding, await account.resolveAccountEncryption(args.signal),
            { sessionId, dataEncryptionKey: birth.value }, input.executionTarget.machineId),
    });
    return { ...started, initialInput };
}

function readWorkflowResult(result: Awaited<ReturnType<WorkflowActionExecute>>) {
    const failure = parseActionExecuteFailure(result);
    if (failure) throw createActionExecuteFailureError(failure);
    return result;
}

/** Browser adapters for the same committed birth lifecycle consumed by the CLI. */
export async function createUiPreparedSessionBirthV1<TStarted = never>(
    account: LazyActionAccountContext,
    args: SpawnArgs,
    continuation: SessionCreationHostContinuationV1,
    ordinary?: UiOrdinarySessionStartV1<TStarted>,
): Promise<SessionSpawnNewResultV1 | TStarted> {
    const input = args.admittedInput;
    const { hostOnboarding } = continuation;
    if (!input || !hostOnboarding) {
        return { type: 'error' as const, code: 'permission_denied' as const, retryable: false as const };
    }
    const target = await readUiPreparedBirthTarget(account, input.executionTarget.machineId, args.signal);
    if (target === 'scoped' && ordinary) return startScopedTemplateSession(account, args, input, continuation, hostOnboarding, ordinary);
    if (!target || target === 'scoped') return { type: 'error', code: 'target_unavailable', retryable: true };
    const { machine, recipient, accountEncryption, ownContentRootTarget, writesSessionSelf } = target;
    const { installationId } = recipient;
    const { accountMode, encryption } = accountEncryption;
    const prepareSealer = () => prepareInstalledRequestSealerV1({ ...recipient, machineId: machine.id, randomBytes,
        executorKeyPin: readPreparedBirthExecutorKeyPin(account, accountMode, machine) });
    const foreign = machine.access && machine.access.custodian.accountId !== account.accountId;
    const checkedSealer = foreign ? prepareSealer() : undefined;
    const nativeSandbox = await resolvePreparedBirthNativeSandbox(account, input, machine, accountEncryption, args.signal);
    const modelSelection = readAuthoredSessionModelSelection(input) ?? undefined;
    const modelBinding = modelSelection?.v === 2 && modelSelection.ref.source === 'team_resource'
        ? sessionModelSelectionV2TeamBindingIntent(modelSelection)
        : undefined;
    const teamCredentialBindings = mergeSessionTeamCredentialBindingIntents({
        explicit: input.teamCredentialBindings,
        admitted: modelBinding ? [modelBinding] : undefined,
    });
    const correspondence = buildSessionCreationCorrespondence({ identity: { sessionCreationTag: args.sessionCreationTag }, recipe: {
        execution: { machineId: input.executionTarget.machineId, directory: input.directory },
        organization: normalizeSessionCreationOrganizationPlacementV1(input.organizationPlacement),
        agentTarget: input.agentTarget, modelSelection: modelSelection ?? null, profileId: input.profileId ?? null,
        recordAssociationKey: input.recordAssociationKey,
        approvalProfileId: input.approvalProfileId, identity: input.identity, memoryEnabled: input.memoryEnabled,
        promptStack: input.promptStack, secretReferenceOverlay: input.secretReferenceOverlay,
        ...(args.context?.admittedPresetSecretBindingsV1 ? { admittedPresetSecretBindingsV1: args.context.admittedPresetSecretBindingsV1 } : {}),
        requestedPermissionMode: input.permissionMode ?? null, agentModeId: input.agentModeId ?? null,
        configuration: input.configuration ?? null, connectedServices: input.connectedServices ?? null,
        capabilitySelection: input.capabilitySelection ?? null, transcriptStorage: input.transcriptStorage ?? null,
        terminal: input.terminal ?? null, allowedTools: input.allowedTools, unlistedTools: input.unlistedTools,
        ...(input.initialToolCalls ? { initialToolCalls: input.initialToolCalls } : {}),
        ...(input.codingPromptBehaviorOverrides ? { codingPromptBehaviorOverrides: input.codingPromptBehaviorOverrides } : {}),
        ...(input.projectContext ? { projectContext: input.projectContext } : {}),
        ...(input.initialVoiceConversation ? {
            initialVoiceConversation: input.initialVoiceConversation,
            ...(input.agentSessionStartupInstructionsV1 ? { agentSessionStartupInstructionsMarkerV1: {
                v: input.agentSessionStartupInstructionsV1.v, id: input.agentSessionStartupInstructionsV1.id,
                revision: input.agentSessionStartupInstructionsV1.revision,
            } } : {}),
        } : {}),
        ...(input.checkoutCreationDraft ? { checkoutCreationDraft: input.checkoutCreationDraft } : {}),
        ...(input.sideChatUiRouteV1 ? { sideChatUiRouteV1: input.sideChatUiRouteV1 } : {}),
    } });
    const accountSettings = await account.readSettings();
    account.assertCurrent();
    const metadata = buildCommittedLaunchMetadata({ options: {
        machineId: input.executionTarget.machineId, sessionCreationCorrespondence: correspondence, manager: input.manager,
        identity: input.identity, memoryEnabled: input.memoryEnabled, approvalProfileId: input.approvalProfileId,
        promptStack: input.promptStack, initialTitle: input.title, initialSessionRolesV1: args.initialSessionRolesV1,
        modelSelection, connectedServices: input.connectedServices,
        sessionConfigOptionOverrides: input.configuration
            ? buildSessionConfigOptionOverridesFromServerStart(input.configuration) ?? undefined : undefined,
        capabilitySelection: input.capabilitySelection, allowedTools: input.allowedTools,
        unlistedTools: input.unlistedTools, workspaceWrites: args.context?.workspaceWrites, nativeSandbox,
        authoringOrigin: input.authoringOrigin, teamCredentialBindings,
    }, ...(input.directory.kind === 'path' ? { directory: input.directory.path } : {}),
        agentModeId: input.agentModeId, accountSettings,
        materializationIdentity: generateConnectedServiceMaterializationIdentityV1({ randomBytes }) });
    const accountOwnerContent = await resolveSessionOwnerContentForWrite({ credentials: account.credentials,
        identity: accountEncryption.identity ?? { mode: accountMode }, encryption, serverId: account.serverId });
    const result = await commitPreparedSessionBirthV1({
        commit: async () => {
            const created = await createSessionCreateOrLoad({ credentials: account.credentials, accountMode, encryption,
                accountOwnerContent,
                tag: correspondence.sessionCreationTag, metadata, randomBytes,
                recordAssociationKey: correspondence.recipe.recordAssociationKey,
                ...(writesSessionSelf ? { selfBirthTarget: { machineId: machine.id, installationId } } : {}),
                recipientHomeId: account.serverIdentityId,
                organizationPlacement: correspondence.recipe.organization, initialAccess: input.initialAccess,
                primaryTeamId: input.primaryTeamId, teamCredentialBindings,
                manager: input.manager,
                request: (path, init) => account.request(path, { ...init, signal: args.signal }),
                assertCurrent: account.assertCurrent,
            });
            return { sessionId: created.session.id, disposition: created.disposition,
                metadataRevision: created.session.metadataVersion, value: created.session };
        },
        authenticateRejoin: async birth => {
            const ownerEnvelope = birth.value.ownerMetadata;
            const material = accountMode !== 'e2ee' ? null
                : ownerEnvelope?.t === 'encrypted' && ownerEnvelope.c.startsWith(ACCOUNT_SCOPED_BLOB_V2_PREFIX)
                    ? accountOwnerContent.material
                    : accountEncryption.identity?.rotatedContentKeyFingerprint ? null
                        : resolveAccountScopedCryptoMaterialFromCredentials(account.credentials);
            const opened = openSessionOwnerMetadataEnvelopeV1({ accountMode, envelope: ownerEnvelope, material });
            if (!opened.ok || !sessionCreationCorrespondenceMatchesV1(
                opened.ownerMetadata.system?.sessionCreationCorrespondenceV1, correspondence,
            )) throw Object.assign(new Error('Session creation correspondence conflicts'), { code: 'creation_conflict' });
        },
        bindMachine: async birth => {
            account.assertCurrent();
            const path = `/v1/access-keys/${encodeURIComponent(birth.sessionId)}/${encodeURIComponent(input.executionTarget.machineId)}`;
            const headers = { Authorization: `Bearer ${account.credentials.token}` };
            const existing = await account.request(path, { method: 'GET', headers, signal: args.signal });
            account.assertCurrent();
            if (!existing.ok) throw new Error(`Session Machine access-key lookup failed (${existing.status})`);
            const found: unknown = await existing.json();
            if (found && typeof found === 'object' && Reflect.get(found, 'accessKey')) return;
            const body = { data: `session-machine-control:${encodeBase64(randomBytes(16), 'base64url')}` };
            const created = await account.request(path, { method: 'POST',
                headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: args.signal });
            account.assertCurrent();
            if (created.status !== 200 && created.status !== 409) {
                throw new Error(`Session Machine access-key binding failed (${created.status})`);
            }
        },
        beforeLaunch: async birth => {
            if (accountMode === 'e2ee' && (input.primaryTeamId
                || input.initialAccess?.grants.some(grant => grant.subject.kind !== 'account'))) {
                const capturedEncryptionScope = encryption?.getCurrentEncryptionGenerationScope({ serverId: account.serverId, sessionId: birth.sessionId });
                const sessionKey = await readTransferableSessionKey({ session: birth.value, encryption });
                const prepared = await withActionAccountRequestSignal(account, args.signal, async signal => {
                    // A captured Account lifetime always supplies the merged cancellation signal.
                    const guard = { signal: signal!, check: account.assertCurrent,
                        isCurrent: () => !signal?.aborted && account.accountLifetime.isCurrent() };
                    return prepareCurrentSessionDataKeyEnvelopes({ sessionEncryptionMode: accountMode,
                        actor: { accountId: account.accountId,
                            readXWingPublicKey: async () => await encryption?.readOwnAccountXWingPublicKey?.() },
                        scope: { session: { serverId: account.serverId, sessionId: birth.sessionId } },
                        transport: createEnvelopeTransport({ authority: account, guard, sessionId: birth.sessionId }),
                        sessionDataKey: sessionKey?.dataKey ?? null,
                        shareStatement: sessionKey?.sharedMetadata.teamShareStatementV1,
                        encryption: encryption ?? undefined, capturedEncryptionScope,
                        isHostScopeCurrent: guard.isCurrent });
                });
                account.assertCurrent();
                if (prepared.status === 'scope_changed') {
                    throw Object.assign(new Error('Account scope changed'), { code: 'action_account_scope_changed' });
                }
                if (prepared.status === 'session_data_key_unavailable') {
                    throw new SessionInitialAccessEnvelopeHostError('session_data_key_unavailable');
                }
            }
            return continuation.beforeLaunch(birth);
        },
        submitInitialInput: async birth => {
            account.assertCurrent();
            const storedEnvelope = birth.value.dataEncryptionKey
                ? decodeEncryptedDataKeyEnvelopeV1Base64(birth.value.dataEncryptionKey) : null;
            const usesOwnRoot = storedEnvelope?.[0] === ENCRYPTED_DATA_KEY_SELF_TAG;
            if (usesOwnRoot && !ownContentRootTarget) {
                return { status: 'rejected', code: 'session_input_target_unavailable', effectAttempted: false };
            }
            if (!usesOwnRoot && writesSessionSelf) await requireMachineRequesterCustodyAccessV1({ requesterAccountId: account.accountId, accountEncryptionMode: accountMode, machine });
            return submitHostOnboarding(account, args, hostOnboarding, accountEncryption, { sessionId: birth.sessionId,
                dataEncryptionKey: birth.value.dataEncryptionKey }, input.executionTarget.machineId, async () => {
                const seal = usesOwnRoot ? undefined : checkedSealer ?? prepareSealer();
                const requesterCredentials = !seal ? undefined : await prepareRequesterAccountCredentials(account, {
                    machineId: machine.id, ownMachine: machine.access?.custodian.accountId === account.accountId }, args.signal);
                account.assertCurrent();
                return !seal || !requesterCredentials
                    ? { v: 1 as const, kind: 'own_content_root_v1' as const, installationId }
                    : (() => {
                        const request = {
                            kind: 'requester_session_bootstrap_v1', input: { ...input, teamCredentialBindings },
                            requesterBootstrap: { ...buildRequesterSessionCreationContext(requesterCredentials),
                                sessionId: birth.sessionId, sessionCreationDisposition: birth.disposition },
                        } as const;
                        return seal(accountMode === 'e2ee' ? proveSessionRequesterRequestV1(request, resolveAccountProofKeys(account.credentials)) : request)
                            .requesterBootstrap;
                    })();
            });
        },
    }).finally(() => accountOwnerContent.release?.());
    return { type: 'success' as const, sessionId: result.birth.sessionId, executionTarget: input.executionTarget,
        organizationPlacement: correspondence.recipe.organization,
        disposition: result.birth.disposition, initialInput: result.initialInput };
}
