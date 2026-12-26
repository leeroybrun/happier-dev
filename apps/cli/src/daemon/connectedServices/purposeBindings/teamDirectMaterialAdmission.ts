import type { TeamCredentialOperationRequestHeaders } from '../directMaterial/teamCredentialDirectMaterialHttp';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { JsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import type { QualifiedConnectedAccountPurposeTeamResourceSelectionV1 } from '@happier-dev/protocol/connect/connected-account-purpose-bindings';
import { PluginError } from '@happier-dev/cli-common/plugins/errors';
import { connectedAccountListedAccountOutOfScope as listedAccountOutOfScope } from '@happier-dev/cli-common/connectedAccounts';
import type { QualifiedConnectedAccountRef } from '@happier-dev/protocol';
import type { TeamCredentialDirectMaterialClient } from '../directMaterial/teamCredentialDirectMaterialClient';
import type { TeamCredentialDirectMaterialOperationFailure, TeamCredentialDirectMaterialUnavailableReason } from '@happier-dev/protocol/teams/credentials/directMaterialOpenerV1';
import { projectTeamResourceSelectionToSessionPurposeBinding, type ConnectedAccountPurposeBindingOwner, type ConnectedAccountPurposeBindingOwnerDependencies, type ConnectedAccountTeamDirectMaterialOrigin, type ConnectedAccountPurposeBindingSubject } from './ConnectedAccountPurposeBindingOwner';
import type { ConnectedServiceCredentialRevisionV1 } from '@happier-dev/protocol';
import type { QualifiedConnectedAccountEstablishedRuntimeOwner } from '../qualifiedConnectedAccountEstablishedRuntimeOwner';

export function teamDirectMaterialFailure(
  reason: TeamCredentialDirectMaterialUnavailableReason,
  service: QualifiedConnectedAccountRef['service'],
): PluginError {
  switch (reason) {
    case 'preparing':
      return new PluginError({
        code: 'plugin_connected_account_direct_material_preparing',
        message: 'Shared Connected Account access is still being prepared',
        retryable: true,
        remediation: { kind: 'retry' },
      });
    case 'temporarily_unavailable':
      return new PluginError({
        code: 'plugin_connected_account_direct_material_temporarily_unavailable',
        message: 'Shared Connected Account access is temporarily unavailable',
        retryable: true,
        remediation: { kind: 'retry' },
      });
    case 'source_changed':
      return new PluginError({
        code: 'plugin_connected_account_direct_material_source_changed',
        message: 'The shared Connected Account source changed and is being updated',
        retryable: true,
        remediation: { kind: 'retry' },
      });
    case 'recipient_binding_changed':
      return new PluginError({
        code: 'plugin_connected_account_direct_material_recipient_binding_changed',
        message: 'This device needs current Account encryption material before using the shared Connected Account',
        remediation: { kind: 'openSettings', path: '/settings/account/security' },
      });
    case 'team_seat_required':
      return teamDirectMaterialOperationFailure({ error: reason });
    case 'access_removed':
      return new PluginError({
        code: 'plugin_connected_account_direct_access_removed',
        message: 'Access to the shared Connected Account was removed',
        remediation: { kind: 'selectAccount', service },
      });
    case 'disabled':
      return new PluginError({
        code: 'plugin_connected_account_direct_material_disabled',
        message: 'Direct access to the shared Connected Account is disabled',
        remediation: { kind: 'selectAccount', service },
      });
    case 'unsupported_direct_source':
      return new PluginError({
        code: 'plugin_connected_account_direct_material_unsupported',
        message: 'This client cannot use the shared Connected Account directly',
        remediation: { kind: 'selectAccount', service },
      });
    case 'invalid_material':
      return new PluginError({
        code: 'plugin_connected_account_direct_material_invalid',
        message: 'The shared Connected Account material must be repaired before it can be used',
      });
    case 'resource_corrupt':
      return new PluginError({
        code: 'plugin_connected_account_direct_resource_corrupt',
        message: 'The shared Connected Account resource must be repaired before it can be used',
      });
  }
}

type InvokeDirectMaterial = QualifiedConnectedAccountEstablishedRuntimeOwner['invokeDirectMaterial'];
type TeamDirectMaterializeInput = Parameters<NonNullable<ConnectedAccountPurposeBindingOwnerDependencies['materializeTeamDirect']>>[0];

/**
 * Runs one opened direct Team payload through the account's provider runtime. Shared by material the
 * Home opens for this Machine's own Account and material a teammate's Session grant carries.
 */
export async function materializeOpenedTeamDirectMaterial(params: Readonly<{
  establishedRuntimeOwner: Readonly<{
    invokeDirectMaterial(input: Parameters<InvokeDirectMaterial>[0]): ReturnType<InvokeDirectMaterial>;
  }>;
  input: TeamDirectMaterializeInput;
  opened: Extract<Awaited<ReturnType<TeamCredentialDirectMaterialClient['open']>>, { ok: true }>;
  isCurrent(): Promise<boolean>;
}>) {
  const { input, opened } = params;
  if (
    opened.payload.material.kind !== 'qualified_connected_account'
    || opened.payload.sourceMember.kind !== 'connected_account'
    || opened.payload.sourceMember.connectedAccountId !== input.account.accountId
    || opened.payload.sourceMember.service.pluginId !== input.account.service.pluginId
    || opened.payload.sourceMember.service.localId !== input.account.service.localId
  ) {
    throw teamDirectMaterialFailure('invalid_material', input.account.service);
  }
  const materialization = await params.establishedRuntimeOwner.invokeDirectMaterial({
    account: input.account,
    sourceVersion: opened.payload.sourceVersion,
    material: opened.payload.material,
    operation: Object.freeze({ kind: 'materialize', request: input.request,
      ...(input.existingFiles ? { existingFiles: input.existingFiles } : {}),
      ...(input.sourceFiles ? { sourceFiles: input.sourceFiles } : {}) }),
    ...(input.observeMaterializationSecretValues
      ? { observeMaterializationSecretValues: input.observeMaterializationSecretValues } : {}),
    isCurrent: params.isCurrent,
    signal: input.signal,
  });
  input.credentialRevisionBasis?.captureCredentialRevision(input.origin.resourceId as ConnectedServiceCredentialRevisionV1);
  input.captureAdmittedResource?.({
    teamId: opened.payload.teamId,
    displayName: null,
    resourceRevision: opened.payload.resourceRevision,
  });
  return materialization;
}

export function teamDirectMaterialOperationFailure(
  error: TeamCredentialDirectMaterialOperationFailure,
): PluginError {
  const remediation = error.error === 'team_authentication_required'
    || error.error === 'team_authentication_policy_unavailable'
    ? { kind: 'openSettings' as const, path: '/settings/teams/authentication' }
    : undefined;
  return new PluginError({
    code: error.error,
    message: error.error,
    ...(remediation ? { remediation } : {}),
  });
}

export type ConnectedAccountActionPurposeBindingSubject = Extract<ConnectedAccountPurposeBindingSubject, { kind: 'action_operation' }>;

type DirectMaterialOperation = Readonly<{
  requestId: string;
  pluginVersions: ReadonlyMap<string, string>;
}>;

/** The existing finite operation lease retains the material admitted before effects. */
export async function admitTeamDirectActionMaterialOrigins(input: Readonly<{
  subject: ConnectedAccountActionPurposeBindingSubject;
  origins: readonly ConnectedAccountTeamDirectMaterialOrigin[];
  openTeamDirect?: TeamCredentialDirectMaterialClient['open'];
  resolveRequestHeaders?: TeamCredentialOperationRequestHeaders;
  directMaterialOperation?: DirectMaterialOperation;
  signal: AbortSignal;
}>): Promise<readonly ConnectedAccountTeamDirectMaterialOrigin[]> {
  if (input.origins.length === 0) return Object.freeze([]);
  input.signal.throwIfAborted();
  const openTeamDirect = input.openTeamDirect;
  if (!openTeamDirect) throw listedAccountOutOfScope();
  const operation = input.directMaterialOperation;
  const prepared = input.origins.map((origin) => {
    const pluginVersion = operation ? operation.pluginVersions.get(origin.purpose.consumer.pluginId) : input.subject.pluginVersion;
    if (!pluginVersion) throw teamDirectMaterialFailure('access_removed', origin.disclosedMember.service);
    return { origin, pluginVersion };
  });
  const openedResults = await Promise.all(prepared.map(({ origin, pluginVersion }) => (
    openTeamDirect({
      ...(origin.teamId ? { teamId: origin.teamId } : {}),
      resourceId: origin.resourceId,
      consumer: { kind: 'action_operation', operationId: operation?.requestId ?? input.subject.operationId,
        actionId: input.subject.actionId, pluginVersion, purpose: origin.purpose },
      slot: { kind: 'connected_service_purpose', purpose: origin.purpose },
      disclosedMember: origin.disclosedMember,
      signal: input.signal,
      resolvePlatformOperationRequestHeaders: input.resolveRequestHeaders,
    })
  )));
  input.signal.throwIfAborted();
  const origins: ConnectedAccountTeamDirectMaterialOrigin[] = [];
  for (let i = 0; i < prepared.length; i += 1) {
    const { origin } = prepared[i]!;
    const opened = openedResults[i]!;
    if (!opened.ok) {
      if ('operationError' in opened) throw teamDirectMaterialOperationFailure(opened.operationError);
      throw teamDirectMaterialFailure(opened.reason, origin.disclosedMember.service);
    }
    origins.push(Object.freeze({ ...origin, admittedActionMaterial: opened }));
  }
  return Object.freeze(origins);
}

export type ActionPurposeBindingAdmissionInput = Omit<Parameters<ConnectedAccountPurposeBindingOwner['activatePurposeBindings']>[0], 'subject'> & Readonly<{
  subject: ConnectedAccountActionPurposeBindingSubject;
  teamResourceSelections?: readonly QualifiedConnectedAccountPurposeTeamResourceSelectionV1[];
  resolveRequestHeaders?: TeamCredentialOperationRequestHeaders;
  directMaterialOperation?: DirectMaterialOperation;
  signal: AbortSignal;
}>;
export type BrokeredActionExecutionInput = Readonly<{
  input: JsonValue;
  readGuestHostPrivateKey?: () => Promise<string>;
  beforeHandlerInvocation?: () => void | Promise<void>;
}>;
export type ExecuteTeamCredentialBrokerAction = (input: BrokeredActionExecutionInput & Readonly<{
  subject: ConnectedAccountActionPurposeBindingSubject;
  teamResourceSelections: readonly QualifiedConnectedAccountPurposeTeamResourceSelectionV1[];
  resolveRequestHeaders?: TeamCredentialOperationRequestHeaders;
  signal: AbortSignal;
}>) => Promise<ActionExecuteResult>;
export type ActionPurposeBindingAdmission =
  | Readonly<{ kind: 'local'; lease: ReturnType<ConnectedAccountPurposeBindingOwner['activatePurposeBindings']> }>
  | Readonly<{ kind: 'brokered'; execute(input: BrokeredActionExecutionInput): Promise<ActionExecuteResult> }>;

/** One mode owner for finite Action credentials, before either execution path. */
export function createActionPurposeBindingAdmission(dependencies: Readonly<{
  activatePurposeBindings: ConnectedAccountPurposeBindingOwner['activatePurposeBindings'];
  openTeamDirect?: TeamCredentialDirectMaterialClient['open'];
  executeTeamCredentialBrokerAction?: ExecuteTeamCredentialBrokerAction;
}>): (input: ActionPurposeBindingAdmissionInput) => Promise<ActionPurposeBindingAdmission> {
  return async input => {
    input.signal.throwIfAborted();
    const teamResourceSelections = input.teamResourceSelections ?? [];
    if (teamResourceSelections.some(entry => entry.selection.deliveryMode === 'brokered')) {
      const execute = dependencies.executeTeamCredentialBrokerAction;
      if (!execute) throw listedAccountOutOfScope();
      return Object.freeze({ kind: 'brokered' as const, execute: async (execution: BrokeredActionExecutionInput) => {
        input.signal.throwIfAborted();
        return await execute({ ...execution, subject: input.subject, teamResourceSelections, signal: input.signal,
          resolveRequestHeaders: input.resolveRequestHeaders });
      } });
    }
    const projections = teamResourceSelections.map(entry => {
      if (entry.selection.deliveryMode !== 'direct') throw listedAccountOutOfScope();
      const projection = projectTeamResourceSelectionToSessionPurposeBinding({ ...entry, service: entry.selection.disclosedMember.service });
      if (!projection) throw listedAccountOutOfScope();
      return projection;
    });
    const directMaterialOrigins = await admitTeamDirectActionMaterialOrigins({ subject: input.subject,
      origins: [...(input.directMaterialOrigins ?? []), ...projections.map(entry => entry.origin)],
      openTeamDirect: dependencies.openTeamDirect, signal: input.signal, resolveRequestHeaders: input.resolveRequestHeaders,
      directMaterialOperation: input.directMaterialOperation });
    input.signal.throwIfAborted();
    const { signal: _signal, teamResourceSelections: _teamResourceSelections, resolveRequestHeaders: _resolveRequestHeaders,
      directMaterialOperation: _directMaterialOperation, ...activation } = input;
    const lease = dependencies.activatePurposeBindings({ ...activation,
      bindings: [...input.bindings, ...projections.map(entry => entry.binding)], directMaterialOrigins });
    return Object.freeze({ kind: 'local' as const, lease });
  };
}
