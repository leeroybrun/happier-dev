import { ACCOUNT_KEY_NOT_HERE } from '@/api/encryption/resourceDataKey';
import { isDeepStrictEqual } from 'node:util';
import type { StoredCredentials } from '@/persistence';
import { readStoredCredentialsForServerId, sameStartedSignIn } from '@/persistence';
import { configuration } from '@/configuration';
import { fetchAccountProfile } from '@/api/accountProfile';
import { resolveCliAccountContentStorageContext } from '@/api/client/accountKvJsonTransport';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { prepareExternalActionRequesterAccountAuthorizationResult, resolveSessionTelemetryCollectorMachineId } from '@/api/externalActionExecutionAuthorization';
import { projectSessionActionIssuerRefusal, type ExternalActionIssuerRefusal } from '@/api/externalActionIssuerRefusal';
import type { CurrentMachineExecutionOriginContext } from '@/api/machine/resolveCurrentMachineExecutionOriginContext';
import type { CliServerFeaturesSnapshot } from '@/features/serverFeaturesClient';
import { decodeJwtPayload } from '@/cloud/decodeJwtPayload';
import { readInstallationIdentityIfExistsSync } from '@/daemon/identity/store';
import { resolveAvailableAccountSettings } from '@/settings/accountSettings/resolveAvailableAccountSettings';
import { readManagedMachine } from '@/machines/managed/readManagedMachine';
import { resolveRequesterDeploymentMachine } from '@/deployments/resolveRequesterDeploymentMachine';
import { isDeploymentEnvironmentPlacementActionV1, readDeploymentExecutionMachineOperandV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { ExternalActionActionIdV1Schema, type ExternalActionExecutionAuthorizationV1, type ExternalActionTargetV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { projectExternalActionAccountMaterialV2 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { MANAGED_MACHINE_ACTION_IDS_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { isUnapprovedWorkForAnotherPersonV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import { buildApprovalExecutionOriginV1 } from '@happier-dev/protocol/actions/actionExecutor';
import { ACTION_INVOKE_ACTION_ID_V1, readSessionActionOriginalTargetFramingV1 } from '@happier-dev/protocol/actions/actionIds';
import { readAgentMachineDriveActionV1 } from '@happier-dev/protocol/actions/agentStartActions';
import { projectExternalActionRequesterInvocationContextV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { signExternalActionApprovalInputV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import type { RequesterWorkAttributionV1 } from '@happier-dev/protocol/machines/requesterWorkAttributionV1';
import { resolveExternalActionMachineTarget } from '../externalActions/reconcileExternalActionTarget';
import { createDaemonApprovalExecutionOriginCurrentnessFromCredentials } from '../externalActions/daemonExternalActionTargetResolver';
import type { createDaemonSessionAccountActionExecutor, SessionAccountCatalogPreparation } from '../agentRuntime/createDaemonSessionAccountActionExecutor';
import { projectRequesterAccountActionAuthorization, type RequesterSessionRuntimeContext } from '../sessionEncryption/requesterSessionCredentials';
import { captureOrdinaryAccountOperationContext, readOrdinaryRequesterSessionAccountCustodyForHost } from '../sessionEncryption/ordinaryRequesterSessionAccountCustody';

type SessionAccountActionAuthorizationParams = Readonly<{
  credentials: StoredCredentials;
  requesterRuntime: Pick<RequesterSessionRuntimeContext, 'bootstrap' | 'readAccountSettingsSnapshot' | 'isCurrent'> | null;
  serverHttpBaseUrl: string;
  machineId: string;
  serverId: string;
  requesterSessionCustodyServerId?: string;
  externalActionAccountId?: string | null;
  resolveCurrentMachineExecutionOriginContext?: (signal?: AbortSignal) => Promise<CurrentMachineExecutionOriginContext | null>;
  resolveServerFeaturesSnapshot?: () => CliServerFeaturesSnapshot | undefined | Promise<CliServerFeaturesSnapshot | undefined>;
  isSessionCallerCurrent: Parameters<typeof createDaemonApprovalExecutionOriginCurrentnessFromCredentials>[0]['isSessionCallerCurrent'];
  isRuntimeCurrent(): boolean;
  readTrackedSessionAttribution(sessionId: string): RequesterWorkAttributionV1 | undefined;
}>;

function readOrdinarySessionActionCustody(
  params: SessionAccountActionAuthorizationParams,
  { authority, admittedSessionOwnerRead }: Pick<SessionAccountCatalogPreparation, 'authority' | 'admittedSessionOwnerRead'>,
  origin: CurrentMachineExecutionOriginContext,
  isCurrent: () => Promise<boolean>,
) {
  const { credentials, serverHttpBaseUrl } = params;
  const custodyServerId = params.requesterSessionCustodyServerId ?? params.serverId;
  return readOrdinaryRequesterSessionAccountCustodyForHost({
    happyHomeDir: configuration.happyHomeDir, serverId: custodyServerId, serverHttpBaseUrl,
    sessionId: authority.sessionId, machineId: params.machineId, hostHomeServerIdentityId: origin.serverIdentityId,
    sessionCustodianAccountId: params.externalActionAccountId, credentials, admittedSessionOwnerRead,
    attribution: params.readTrackedSessionAttribution(authority.sessionId),
    isCurrent: async () => !authority.signal?.aborted && params.isRuntimeCurrent() && await isCurrent()
      && sameStartedSignIn(credentials, await readStoredCredentialsForServerId(custodyServerId))
      && isDeepStrictEqual(origin, await params.resolveCurrentMachineExecutionOriginContext?.(authority.signal)),
    ...(authority.signal ? { signal: authority.signal } : {}),
  });
}

/** Account reads use the exact admitted Session custody and its own catalog lifetime. */
export async function readDaemonSessionAccountCatalogOperation(
  params: SessionAccountActionAuthorizationParams,
  admission: SessionAccountCatalogPreparation,
) {
  const { authority, isCallerCurrent, admittedSessionOwnerRead, accountEncryptionMode } = admission;
  const signal = authority.signal;
  if (!await isCallerCurrent() || !params.isRuntimeCurrent()) return null;
  const bootstrap = params.requesterRuntime?.bootstrap;
  if (bootstrap) {
    if (bootstrap.settingsWithheld || !bootstrap.homeServerIdentityId
      || bootstrap.getBoundSessionId() !== authority.sessionId
      || bootstrap.credentials.token !== admittedSessionOwnerRead?.token) return null;
    return { operation: bootstrap.savedSecretOperationContext, serverIdentityId: bootstrap.homeServerIdentityId,
      accountEncryptionMode: bootstrap.accountEncryptionMode };
  }
  const origin = await params.resolveCurrentMachineExecutionOriginContext?.(signal);
  if (!origin || origin.machineId !== params.machineId) return null;
  const custody = await readOrdinarySessionActionCustody(params, admission, origin, isCallerCurrent);
  if (!custody) return null;
  const operation = await captureOrdinaryAccountOperationContext(custody, signal);
  return { operation, serverIdentityId: origin.serverIdentityId, accountEncryptionMode, release: operation.withdrawCatalog };
}

/** Original Session issuer preparation; Home remains the admission and purpose owner. */
export function createDaemonSessionAccountActionAuthorizationPreparer(
  params: SessionAccountActionAuthorizationParams,
): NonNullable<Parameters<typeof createDaemonSessionAccountActionExecutor>[0]['prepareExternalActionAuthorization']> {
  const { credentials, requesterRuntime, serverHttpBaseUrl } = params;
  return async ({ operation, authority, isCallerCurrent, sessionActionOrigin, admittedSessionOwnerRead, admittedSessionBirth, targetMachineId, workflowTarget,
    pluginInvocation }) => {
    const refused = (phase: ExternalActionIssuerRefusal['phase'], requiredFact: string) =>
      projectSessionActionIssuerRefusal({ ok: false, phase, requiredFact }, params.machineId, authority.signal);
    // Private/client-only Actions retain their existing Session channel;
    // Home-bound public effects use only the incumbent signed carrier.
    if (
      !ExternalActionActionIdV1Schema.safeParse(operation.actionId)
        .success
    )
      return undefined;
    const invocation = admittedSessionBirth ? projectExternalActionRequesterInvocationContextV1({
      surface: operation.surface ?? 'agent', authority: 'account_automation',
      actionCaller: sessionActionOrigin.caller, ...admittedSessionBirth,
    }) : undefined;
    if (invocation === null) return refused('requester_bootstrap', 'admitted_session_birth_projection');
    const installation = readInstallationIdentityIfExistsSync();
    const origin =
      await params.resolveCurrentMachineExecutionOriginContext?.(
        authority.signal,
      );
    if (
      !installation ||
      !origin ||
      origin.machineId !== params.machineId
    )
      return refused('preparation', 'machine_installation_origin');
    // These reads prepare one authorization input. The Home mint below and
    // final publication retain their independent, fresh isCurrent fences.
    if (!await isCallerCurrent()) return refused('preparation', 'active_session_action');
    // An encrypted person's Session on somebody else's computer: their sign-in is here, their Account key isn't.
    // This computer seals such a request to itself, for the person's own turn only.
    const keyless = requesterRuntime?.bootstrap.accountEncryptionMode === 'e2ee' && credentials.encryption === null
      && !isUnapprovedWorkForAnotherPersonV1({ actionCaller: sessionActionOrigin.caller,
        actionRequestAttributionV1: sessionActionOrigin.actionRequestAttributionV1,
        runtimeAccountId: requesterRuntime.bootstrap.attribution.accountId });
    const [profile, encryption] = await runWithServerHttpBaseUrl(
      serverHttpBaseUrl,
      () => Promise.all([
        fetchAccountProfile({
          token: credentials.token,
          projection: 'self',
          ...(authority.signal ? { signal: authority.signal } : {}),
        }),
        keyless ? { mode: 'e2ee' as const, material: null, settingsVersion: undefined } : resolveCliAccountContentStorageContext({
          credentials,
          serverBaseUrl: serverHttpBaseUrl,
          ...(authority.signal ? { signal: authority.signal } : {}),
        }),
      ]),
    );
    if ((requesterRuntime && profile.id !== requesterRuntime.bootstrap.attribution.accountId)
      || !await isCallerCurrent()) return refused('preparation', 'requester_account_profile');

    const payload = decodeJwtPayload(credentials.token);
    const extras = payload?.extras;
    const hint =
      payload?.tokenEpoch ??
      (extras && typeof extras === 'object' && 'tokenEpoch' in extras
        ? extras.tokenEpoch
        : undefined);
    // A missing legacy epoch may propose zero as associated data only.
    // The authenticated Home mint, not this unverified hint, decides it.
    const tokenEpochHint = hint === undefined ? 0 : hint;
    if (
      typeof tokenEpochHint !== 'number' ||
      !Number.isSafeInteger(tokenEpochHint) ||
      tokenEpochHint < 0
    )
      return refused('preparation', 'token_epoch_hint');
    const actionCrypto = encryption.mode === 'e2ee' && encryption.material ? {
      material: projectExternalActionAccountMaterialV2(encryption.material),
      writePolicy: encryption.admittedWritePolicy,
    } : undefined;
    const { doesExternalActionConsumeRequesterAccountContentV1 } = await import('@happier-dev/protocol/actions/actionSpecs');
    const { loadActionSpecAsync, resolveActionExecutionPlacementForInput } = await import('@happier-dev/protocol/actions/actionSpecsAsync');
    const actionSpec = await loadActionSpecAsync(operation.actionId)
      ?? (await import('@happier-dev/protocol/actions/actionSpecs')).getActionSpec(operation.actionId);
    const executionPlacement = resolveActionExecutionPlacementForInput(actionSpec, operation.input, sessionActionOrigin.caller, operation.surface ?? 'agent');
    let deploymentMachineId: string | undefined;
    if (!targetMachineId && isDeploymentEnvironmentPlacementActionV1(operation.actionId, operation.input, executionPlacement)) {
      deploymentMachineId = readDeploymentExecutionMachineOperandV1(operation.actionId, operation.input);
      if (!deploymentMachineId) {
        const selected = await resolveRequesterDeploymentMachine({ actionId: operation.actionId, input: operation.input,
          credentials, serverApiUrl: serverHttpBaseUrl, serverId: params.serverId,
          context: { surface: operation.surface ?? 'agent', serverId: params.serverId, serverIdentityId: origin.serverIdentityId,
            actionCaller: sessionActionOrigin.caller, ...(authority.signal ? { signal: authority.signal } : {}) } });
        if (!selected.ok) return selected;
        deploymentMachineId = selected.machineId;
      }
    }
    if (!targetMachineId && !deploymentMachineId) {
      // The collector Machine answers the read, as every Environment telemetry read is targeted.
      deploymentMachineId = await resolveSessionTelemetryCollectorMachineId({ actionId: operation.actionId, input: operation.input,
        serverHttpBaseUrl, serverIdentityId: origin.serverIdentityId, token: credentials.token,
        ...(authority.signal ? { signal: authority.signal } : {}) });
    }
    const sessionTargetFraming = readSessionActionOriginalTargetFramingV1(operation.actionId);
    let selectedMachineId = sessionTargetFraming === 'caller'
      ? params.machineId : targetMachineId ?? deploymentMachineId ?? params.machineId;
    // A Team's Preset can run on somebody else's computer. This computer decides the start, and the spawn sends it on as this person's own.
    const presetCustodianId = admittedSessionBirth?.sessionCreationDefaults?.managedPresetControllerAccess?.custodian.accountId;
    if (executionPlacement === 'machine' && (presetCustodianId === undefined || presetCustodianId === profile.id)) {
      let ownerMachineId: string | undefined;
      if ((MANAGED_MACHINE_ACTION_IDS_V1 as readonly string[]).includes(operation.actionId)) {
        const parsed = actionSpec.inputSchema.safeParse(operation.input);
        if (!parsed.success) return refused('preparation', 'managed_action_input');
        const managedInput: unknown = parsed.data;
        if (managedInput && typeof managedInput === 'object' && 'homeId' in managedInput && managedInput.homeId !== origin.serverIdentityId) return refused('preparation', 'managed_home_identity');
        if (managedInput && typeof managedInput === 'object') {
          const managedId = 'managedId' in managedInput ? managedInput.managedId
            : 'managedMachineId' in managedInput ? managedInput.managedMachineId : undefined;
          if (typeof managedId === 'string') {
            const machine = await readManagedMachine({ credentials, serverHttpBaseUrl,
              homeId: origin.serverIdentityId, managedId, ...(authority.signal ? { signal: authority.signal } : {}) });
            if (machine.id !== managedId || machine.homeId !== origin.serverIdentityId || !machine.controller) return refused('preparation', 'managed_controller_target');
            ownerMachineId = machine.controller.machineId;
          }
        }
      }
      ownerMachineId ??= deploymentMachineId;
      const selected = resolveExternalActionMachineTarget({ actionId: operation.actionId, rawInput: operation.input,
        context: { actionCaller: sessionActionOrigin.caller, surface: operation.surface ?? 'agent' },
        ...(targetMachineId ? { target: { kind: 'machine', machineId: targetMachineId } } : {}),
        fallbackMachineId: params.machineId, ...(ownerMachineId ? { ownerMachineId } : {}) });
      if (selected.kind !== 'ready') return refused('preparation', 'action_execution_target');
      selectedMachineId = selected.machineId;
    }
    if (workflowTarget && workflowTarget.machineId !== selectedMachineId) return refused('preparation', 'workflow_machine_target');
    // The existing signed Session reader checks the addressed Session during reach admission.
    // Bind that Session before minting the root and keep the caller and receiver Machine separate.
    const addressedDrive = sessionTargetFraming === 'addressedSession'
      ? readAgentMachineDriveActionV1(operation.actionId, operation.input, {
        surface: operation.surface ?? 'agent', actionCaller: sessionActionOrigin.caller,
        defaultSessionId: sessionActionOrigin.caller.sessionId,
      }) : null;
    const target: ExternalActionTargetV1 = addressedDrive?.target.kind === 'session' ? addressedDrive.target
      : sessionTargetFraming === 'caller' ? { kind: 'session', sessionId: sessionActionOrigin.caller.sessionId }
      : workflowTarget ?? { kind: 'machine', machineId: selectedMachineId };
    // A Workflow Run takes its key and its person's accounts along, which only their App holds. The App starts it here after their yes.
    if (keyless && operation.actionId === 'workflow.run.start' && selectedMachineId === params.machineId) return { requesterAppStart: target };
    // A plugin's Action says itself when it needs what the person saved, and then asks them.
    if (keyless && (selectedMachineId !== params.machineId
      || operation.actionId !== ACTION_INVOKE_ACTION_ID_V1 && doesExternalActionConsumeRequesterAccountContentV1({ actionId: operation.actionId, input: operation.input, target }))) return ACCOUNT_KEY_NOT_HERE;
    const isCurrent = async () => {
      const current = readInstallationIdentityIfExistsSync();
      return (
        current?.installationId === installation.installationId &&
        current.publicKey === installation.publicKey &&
        (await isCallerCurrent())
      );
    };
    const managedContinuation = operation.actionId === 'machines.managed.acquire'
      || operation.actionId === 'machines.managed.bootstrap.retry';
    const accountSettings = managedContinuation
      ? requesterRuntime?.readAccountSettingsSnapshot().settings
        ?? await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => resolveAvailableAccountSettings({
          credentials, publication: 'invocation', signal: authority.signal,
        }))
      : null;
    const acceptedCurrentness = managedContinuation
      ? createDaemonApprovalExecutionOriginCurrentnessFromCredentials({
          credentials,
          machineId: params.machineId,
          serverId: params.serverId,
          serverApiUrl: serverHttpBaseUrl,
          isSessionCallerCurrent: params.isSessionCallerCurrent,
          ...(params.resolveServerFeaturesSnapshot
            ? { resolveServerFeaturesSnapshot: params.resolveServerFeaturesSnapshot }
            : {}),
        })
      : undefined;
    if (managedContinuation && (!accountSettings || !acceptedCurrentness)) return refused('preparation', 'managed_continuation_context');
    const preparedAuthorization =
      await prepareExternalActionRequesterAccountAuthorizationResult({
        actionId: operation.actionId,
        input: operation.input,
        requestId: operation.requestId,
        target,
        machineId: selectedMachineId,
        sourceMachineId: params.machineId,
        accountId: profile.id,
        accountEncryptionMode: encryption.mode,
        tokenEpochHint,
        token: credentials.token,
        credentials,
        ...(actionCrypto ? { actionCrypto } : {}),
        // Another receiving computer prepares the preset again by itself.
        ...(selectedMachineId === params.machineId && (presetCustodianId === undefined || presetCustodianId === profile.id) && admittedSessionBirth?.sessionCreationDefaults?.managedPresetAcquisition
          ? { managedPresetAcquisition: admittedSessionBirth.sessionCreationDefaults.managedPresetAcquisition } : {}),
        serverId: params.serverId,
        serverIdentityId: origin.serverIdentityId,
        serverHttpBaseUrl,
        installationId: installation.installationId,
        privateKey: installation.privateKey,
        sessionActionOrigin,
        ...(pluginInvocation ? { pluginInvocation } : {}),
        isCurrent,
        ...(managedContinuation && accountSettings && acceptedCurrentness ? {
          isContinuationCurrent: async (acceptedAuthorization: ExternalActionExecutionAuthorizationV1) => {
            const currentInstallation = readInstallationIdentityIfExistsSync();
            if (authority.signal?.aborted
              || currentInstallation?.installationId !== installation.installationId
              || currentInstallation.publicKey !== installation.publicKey
              || requesterRuntime && !await requesterRuntime.isCurrent()) return false;
            const acceptedOrigin = buildApprovalExecutionOriginV1({
              actionId: operation.actionId,
              input: operation.input,
              targetSessionId: null,
              context: {
                surface: operation.surface ?? 'agent', authority: 'account_automation',
                serverId: params.serverId, serverIdentityId: origin.serverIdentityId,
                runtimeAccountId: profile.id, actionRequestId: operation.requestId,
                actionCaller: sessionActionOrigin.caller,
                defaultSessionId: sessionActionOrigin.caller.sessionId,
                callerPermissionMode: sessionActionOrigin.callerPermissionMode,
                causalPermissionAuthority: sessionActionOrigin.causalPermissionAuthority,
                actionRequestAttributionV1: sessionActionOrigin.actionRequestAttributionV1,
                ...(sessionActionOrigin.workspaceWrites
                  ? { workspaceWrites: sessionActionOrigin.workspaceWrites } : {}),
                sessionInputSource: { sourceSessionId: sessionActionOrigin.caller.sessionId,
                  sourceTurnId: sessionActionOrigin.sourceTurnId,
                  ...(sessionActionOrigin.sourceInputId ? { sourceInputId: sessionActionOrigin.sourceInputId } : {}),
                  via: 'action' },
                sessionAgentSpawnPolicyV1: accountSettings.sessionAgentSpawnPolicyV1,
                externalActionExecutionAuthorization: acceptedAuthorization,
                externalActionTarget: target,
                signExternalActionApprovalInput: ({ actionId, input: actionInput, target: actionTarget, requesterConfirmation, sessionTargetsV1 }) =>
                  signExternalActionApprovalInputV1({ authorizationToken: acceptedAuthorization.token,
                    actionId, input: actionInput, target: actionTarget, privateKey: installation.privateKey,
                    ...(requesterConfirmation ? { requesterConfirmation } : {}),
                    ...(sessionTargetsV1 ? { sessionTargetsV1 } : {}) }),
              },
            });
            return acceptedOrigin !== null && await acceptedCurrentness({
              origin: acceptedOrigin, actionInput: operation.input,
              ...(authority.signal ? { signal: authority.signal } : {}),
            });
          },
        } : {}),
        ...(authority.signal ? { signal: authority.signal } : {}),
      });
    if ('ok' in preparedAuthorization)
      return projectSessionActionIssuerRefusal(preparedAuthorization, params.machineId, authority.signal, operation.actionId);
    let authorization: ExternalActionExecutionAuthorizationV1 | null = preparedAuthorization.authorization;
    if (authorization && requesterRuntime)
      authorization = keyless ? await projectRequesterAccountActionAuthorization({ authorization, serverIdentityId: origin.serverIdentityId,
        bootstrap: requesterRuntime.bootstrap, accountMaterialWithheld: true,
        ...(invocation ? { invocation } : {}), ...(authority.signal ? { signal: authority.signal } : {}) })
        : await requesterRuntime.bootstrap.projectExternalActionAuthorization(
          authorization,
          origin.serverIdentityId,
          authority.signal,
          invocation,
        );
    else if (authorization) {
      const custody = await readOrdinarySessionActionCustody(params, { authority, admittedSessionOwnerRead }, origin, isCurrent);
      authorization = custody ? await projectRequesterAccountActionAuthorization({ authorization,
        serverIdentityId: origin.serverIdentityId, bootstrap: custody,
        ...(invocation ? { invocation } : {}),
        ...(authority.signal ? { signal: authority.signal } : {}),
      }) : null;
    }
    if (!authorization) return refused('requester_bootstrap', 'requester_account_custody_projection');
    return (await isCurrent())
      ? {
          authorization,
          target,
          originalActionEnvelope: preparedAuthorization.envelope,
          // The Home mint verified this root's Home and installed receiver.
          // Retain its issuer's ingress only when this Session host receives it.
          ...(authorization.binding.machineId === params.machineId
            ? { verifyMachineAdmissionCurrent: isCurrent }
            : {}),
          ...(encryption.settingsVersion !== undefined
            ? { accountSettingsVersion: encryption.settingsVersion }
            : {}),
        }
      : refused('preparation', 'active_session_action');
  };
}
