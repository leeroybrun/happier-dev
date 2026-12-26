import { lazyActionSpecArray } from '../lazyActionSpecValue.js';
import { HOME_CONNECT_AND_FOCUS_ACTION_ID_V1, HOME_DEVICE_CERTIFICATE_ACTIONS, HOME_FORGET_ACTION_ID_V1, HOME_SWITCH_ACTION_ID_V1 } from './machineConnectionActionIdsV1.js';
import { MACHINE_HOME_CLIENT_CERTIFICATE_SET_ACTION_ID_V1, MACHINE_SECURITY_INSPECT_ACTION_ID_V1 } from './machineConnectionActionIdsV1.js';
import { MachineSecurityInspectInputV1Schema, MachineSecurityInspectResultV1Schema } from '../../machines/security/machineSecurityInspectV1.js';
import { MACHINE_CLI_UPDATE_REMOTE_ACTION_ID_V1, MACHINE_ADD_SSH_ACTION_IDS, MACHINE_PAGE_ACTION_IDS, MACHINE_DOCTOR_SNAPSHOT_ACTION_ID, MACHINE_ACTIVITY_LIST_ACTION_ID, MACHINE_PAIRING_CANCEL_ACTION_ID_V1, PERSONAL_HOME_CREATE_ACTION_ID_V1 } from './machineConnectionActionIdsV1.js';
export { MACHINE_ADD_SSH_ACTION_IDS, MACHINE_PAGE_ACTION_IDS, MACHINE_MANAGED_INSTALLATION_ACTION_IDS } from './machineConnectionActionIdsV1.js';
import { lazyZodSchema } from '../../lazyZodSchema.js';
import { RPC_METHODS } from '../../rpc/methods.js';
import { DaemonExecutionRunListResponseSchema } from '../../daemon/executionRuns.js';
import { z } from '../../zodRuntimePolicy.js';
import type { PreNormalizedActionSpec } from '../actionSpecs.js';
import { StrictJsonValueSchema } from '../../json/strictJsonValue.js';
import { SCOPED_RPC_SOCKET_CONNECTION_PHASES } from '../../rpc/errors.js';
import { InstallableCapabilityIdSchema } from '../../installables/descriptor.js';
import { ManagedMachineBootstrapApprovalPromptV1Schema } from '../operations/v1.js';
import { ManagedMachineEnrollmentIdentityV1Schema } from '../../machines/managed/enrollmentIdentityV1.js';
import { RemoteHostAuthModeV1Schema } from '../../remoteHosts/remoteHostSchemasV1.js';
import { redactObservationInputPaths } from './observationRedaction.js';
import { actionInputServerId } from './definition.js';
import { MachineDoctorSnapshotActionResultV1Schema } from '../../diagnostics/doctorSnapshot.js';
import { DeploymentActivityQueryV1Schema, DeploymentActivityPageV1Schema } from '../../deployments/deploymentActivityPageV1.js';
export { MachineTerminalOpenInputSchema, MachineTerminalListInputSchema } from './machineTerminal.js';

const id = z.string().check(z.trim(), z.minLength(1));
export type MachinePageActionId = typeof MACHINE_PAGE_ACTION_IDS[number];
const machineTarget = { serverId: z.optional(id), machineId: id };
export const MachineDoctorSnapshotActionInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...machineTarget, refresh: z.optional(z.boolean()),
}));
/** An omitted scope preserves the original health-only reply for earlier callers. */
export const MachineDoctorSnapshotRpcInputV1Schema = lazyZodSchema(() =>
  z.extend(MachineDoctorSnapshotActionInputV1Schema, { scope: z.optional(z.literal('doctor')) }));
export const MachineCliUpdateRemoteInputV1Schema = lazyZodSchema(() => z.strictObject(machineTarget));
const MachineCliUpdateRemoteOutputV1Schema = lazyZodSchema(() => z.strictObject({ status: z.literal('accepted') }));
export const MachineActivityListActionInputV1Schema = lazyZodSchema(() => z.extend(DeploymentActivityQueryV1Schema, {
  serverId: z.optional(id),
}));
export const MachineManagedInstallationRespondInputSchema = lazyZodSchema(() => {
  const correlation = { serverId: id, homeId: id, managedId: id, operationId: id, taskId: id };
  return z.discriminatedUnion('purpose', [
    z.strictObject({ ...correlation, purpose: z.literal('approve'),
      prompt: ManagedMachineBootstrapApprovalPromptV1Schema, approved: z.boolean(),
      /** Nobody pressed anything for this answer: Home leaves the sign-in to a member who chose Restricted. */
      unattended: z.optional(z.literal(true)),
      /** The person pressed "Give full access". Every other sign-in answer for a computer somebody else manages is restricted. */
      fullAccess: z.optional(z.literal(true)) }),
    z.strictObject({ ...correlation, purpose: z.literal('establish'), promptId: id,
      password: z.string().check(z.minLength(1)) }),
  ]);
});
export const MachineMetadataUpdateInputSchema = lazyZodSchema(() => z.strictObject({
  ...machineTarget,
  expectedVersion: z.optional(z.number().check(z.int(), z.nonnegative())),
  patch: z.strictObject({
    displayName: z.optional(z.nullable(z.string())),
    windowsRemoteSessionLaunchMode: z.optional(z.nullable(z.enum(['hidden', 'windows_terminal', 'console']))),
  }).check(z.refine(value => Object.keys(value).length > 0)),
}));
export const MachineHomeClientCertificateSetInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...machineTarget,
  credential: z.nullable(z.strictObject({ certificatePath: id, keyPath: id })),
}));
const MachineHomeClientCertificateSetOutputV1Schema = lazyZodSchema(() =>
  z.strictObject({ status: z.enum(['bound', 'removed']) }));
export const MachineStopDaemonInputSchema = lazyZodSchema(() => z.strictObject(machineTarget));
export const MachineRunsListInputSchema = lazyZodSchema(() => z.strictObject(machineTarget));
export const MachineRemoveInputSchema = lazyZodSchema(() => z.strictObject(machineTarget));
const machineRemovalRetirementStatuses = ['revoked', 'revoked_cleanup_pending'] as const;

function projectMachineRemovalRetirementStatus(result: unknown): typeof machineRemovalRetirementStatuses[number] | undefined {
  // The shared receipt owner has already validated the exact Action output.
  if (!result || typeof result !== 'object' || !('ok' in result)) return undefined;
  if (result.ok === true) return 'revoked';
  if ('machineRevoked' in result && result.machineRevoked === true
    && 'providerCleanup' in result && result.providerCleanup === 'pending') return 'revoked_cleanup_pending';
  return undefined;
}
export const MachineCapabilityDetectInputSchema = lazyZodSchema(() => z.strictObject(machineTarget));
export const MachineCapabilityDetectOutputSchema = lazyZodSchema(() => z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('completed') }),
  z.strictObject({ status: z.literal('failed'), reason: z.enum(['not-supported', 'error', 'server-switch-abort']),
    error: z.optional(z.strictObject({ name: z.optional(z.string()), rpcErrorCode: z.optional(z.string()),
      connectionPhase: z.optional(z.enum(SCOPED_RPC_SOCKET_CONNECTION_PHASES)) })),
  }),
]));
export const MachineCapabilityInstallInputSchema = lazyZodSchema(() => z.strictObject({
  ...machineTarget,
  capabilityId: InstallableCapabilityIdSchema,
  method: z.enum(['install', 'upgrade']),
}));
export const MachineCapabilityInstallOutputSchema = lazyZodSchema(() => z.discriminatedUnion('supported', [
  z.strictObject({ supported: z.literal(true), response: z.discriminatedUnion('ok', [
    z.strictObject({ ok: z.literal(true), result: z.optional(StrictJsonValueSchema) }),
    z.strictObject({ ok: z.literal(false), error: z.strictObject({ message: z.string(), code: z.optional(z.string()) }), logPath: z.optional(z.string()) }),
  ]) }),
  z.strictObject({ supported: z.literal(false), reason: z.enum(['not-supported', 'error']),
    requestDisposition: z.optional(z.enum(['notSent', 'outcomeUnknown'])) }),
]));
export const MachineReplacementSetInputSchema = lazyZodSchema(() => z.strictObject({
  ...machineTarget, replacementMachineId: id, confirmActiveOldMachine: z.optional(z.boolean()),
}));
export const MachineReplacementClearInputSchema = lazyZodSchema(() => z.strictObject(machineTarget));
export const MachineReplacementOutputSchema = lazyZodSchema(() => z.union([
  z.strictObject({ ok: z.literal(true) }),
  z.strictObject({ ok: z.literal(false), status: z.number().check(z.int()), error: z.string() }),
]));
export const MACHINE_PAGE_ACTION_INPUT_SCHEMAS = {
  [MACHINE_DOCTOR_SNAPSHOT_ACTION_ID]: MachineDoctorSnapshotActionInputV1Schema,
  [MACHINE_CLI_UPDATE_REMOTE_ACTION_ID_V1]: MachineCliUpdateRemoteInputV1Schema,
  [MACHINE_SECURITY_INSPECT_ACTION_ID_V1]: MachineSecurityInspectInputV1Schema,
  'machines.metadata.update': MachineMetadataUpdateInputSchema,
  [MACHINE_HOME_CLIENT_CERTIFICATE_SET_ACTION_ID_V1]: MachineHomeClientCertificateSetInputV1Schema,
  'machines.daemon.stop': MachineStopDaemonInputSchema,
  'machines.remove': MachineRemoveInputSchema,
  'machines.runs.list': MachineRunsListInputSchema,
  'machines.capabilities.detect': MachineCapabilityDetectInputSchema,
  'machines.capabilities.install': MachineCapabilityInstallInputSchema,
  'machines.replacement.set': MachineReplacementSetInputSchema,
  'machines.replacement.clear': MachineReplacementClearInputSchema,
} as const;
export const MACHINE_PAGE_ACTION_OUTPUT_SCHEMAS = {
  [MACHINE_DOCTOR_SNAPSHOT_ACTION_ID]: MachineDoctorSnapshotActionResultV1Schema,
  [MACHINE_CLI_UPDATE_REMOTE_ACTION_ID_V1]: MachineCliUpdateRemoteOutputV1Schema,
  [MACHINE_SECURITY_INSPECT_ACTION_ID_V1]: MachineSecurityInspectResultV1Schema,
  'machines.runs.list': DaemonExecutionRunListResponseSchema,
  'machines.metadata.update': lazyZodSchema(() => z.strictObject({ version: z.number().check(z.int(), z.nonnegative()) })),
  [MACHINE_HOME_CLIENT_CERTIFICATE_SET_ACTION_ID_V1]: MachineHomeClientCertificateSetOutputV1Schema,
  'machines.daemon.stop': lazyZodSchema(() => z.strictObject({ message: z.string() })),
  'machines.remove': lazyZodSchema(() => z.union([
    z.strictObject({ status: z.enum(machineRemovalRetirementStatuses) }),
    z.strictObject({ ok: z.literal(true), machineAlreadyRevoked: z.boolean(), providerCleanup: z.enum(['complete', 'not_needed']) }),
    z.strictObject({ ok: z.literal(false), status: z.number().check(z.int()), error: z.string(), machineRevoked: z.literal(true), providerCleanup: z.literal('pending'), retryable: z.boolean() }),
    z.strictObject({ ok: z.literal(false), status: z.number().check(z.int()), error: z.string() }),
  ])),
  'machines.capabilities.install': MachineCapabilityInstallOutputSchema,
  'machines.capabilities.detect': MachineCapabilityDetectOutputSchema,
  'machines.replacement.set': MachineReplacementOutputSchema,
  'machines.replacement.clear': MachineReplacementOutputSchema,
} as const;
export type MachinePageActionInput = z.infer<(typeof MACHINE_PAGE_ACTION_INPUT_SCHEMAS)[MachinePageActionId]>;
export const HomeReconnectInputSchema = lazyZodSchema(() => z.strictObject({ serverId: id }));
export const HomeReconnectOutputSchema = HomeReconnectInputSchema;
const savedSshHost = {
  savedHostId: id,
  expectedHostRevision: z.union([z.number().check(z.int(), z.nonnegative(), z.maximum(Number.MAX_SAFE_INTEGER)), z.literal('absent')]),
};
export const PersonalHomeCreateInputSchema = lazyZodSchema(() => z.union([
  z.strictObject({ method: z.literal('this_computer') }),
  z.strictObject({ method: z.literal('ssh'), host: id, username: z.optional(id),
    port: z.optional(z.number().check(z.int(), z.minimum(1), z.maximum(65535))),
    authMode: z.optional(RemoteHostAuthModeV1Schema), identityFilePath: z.optional(id) }),
  z.strictObject({ method: z.literal('ssh'), ...savedSshHost }),
]));
export const PersonalHomeCreateOutputSchema = lazyZodSchema(() => z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('setup_started') }),
  z.strictObject({ status: z.literal('task_started'), taskId: id }),
  z.strictObject({ status: z.literal('created'), address: z.nullable(id) }),
  z.strictObject({ status: z.literal('outcome_unknown'), taskId: id }),
]));
export const HomeConnectInputSchema = lazyZodSchema(() => z.strictObject({
  address: id,
  displayName: z.optional(id),
  acceptInsecureHttp: z._default(z.boolean(), false),
  acceptCanonicalUrl: z._default(z.boolean(), false),
}));
const homeConnectRefusals = () => [
  z.strictObject({ kind: z.literal('invalid_address') }),
  z.strictObject({ kind: z.literal('declined') }),
  z.strictObject({ kind: z.literal('mixed_content') }),
  z.strictObject({ kind: z.literal('unreachable') }),
] as const;
export const HomeConnectOutputSchema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('connected'), serverId: id, serverUrl: id, name: z.string() }),
  ...homeConnectRefusals(),
]));
export const HomeClientCertificateChangeInputSchema = lazyZodSchema(() => z.strictObject({ address: id }));
export const HomeClientCertificateChangeOutputSchema = lazyZodSchema(() => z.strictObject({ status: z.literal('done') }));
const HomeClientScopeSchema = z.enum(['device', 'tab']);
export const HomeSwitchOnClientInputSchema = lazyZodSchema(() => z.strictObject({
  targetHomeId: id, scope: z.optional(HomeClientScopeSchema),
}));
export const HomeForgetOnClientInputSchema = lazyZodSchema(() => z.strictObject({ targetHomeId: id }));
export const HomeConnectAndFocusInputSchema = lazyZodSchema(() => z.extend(HomeConnectInputSchema, {
  scope: z.optional(HomeClientScopeSchema),
}));
export const HomeClientSelectionAcceptedSchema = lazyZodSchema(() => z.strictObject({
  status: z.literal('accepted'), serverId: id,
}));
export const HomeConnectAndFocusOutputSchema = lazyZodSchema(() =>
  z.union([HomeClientSelectionAcceptedSchema, ...homeConnectRefusals()]));
export type HomeClientSelectionRequest =
  | { actionId: typeof HOME_SWITCH_ACTION_ID_V1; input: z.infer<typeof HomeSwitchOnClientInputSchema> }
  | { actionId: typeof HOME_FORGET_ACTION_ID_V1; input: z.infer<typeof HomeForgetOnClientInputSchema> }
  | { actionId: typeof HOME_CONNECT_AND_FOCUS_ACTION_ID_V1; input: z.infer<typeof HomeConnectAndFocusInputSchema> };
export const MachineAddCommandInputSchema = lazyZodSchema(() => z.discriminatedUnion('method', [
  z.strictObject({ method: z.literal('another_computer'), serverId: id, os: z.enum(['macos', 'linux', 'windows']) }),
  z.strictObject({ method: z.literal('ssh'), serverId: id, os: z.enum(['macos', 'linux', 'windows']),
    host: id, username: z.optional(z.string()), port: z.optional(z.number().check(z.int(), z.minimum(1), z.maximum(65535))),
    authMode: z._default(z.enum(['agent', 'keyfile', 'password']), 'agent'), identityFilePath: z.optional(z.string()),
    enrollmentIdentity: z.optional(ManagedMachineEnrollmentIdentityV1Schema),
  }),
]));
export const MachineAddCommandOutputSchema = lazyZodSchema(() => z.strictObject({ command: id, descriptorFileRequired: z.boolean() }));
export const MachinePairingCreateInputSchema = lazyZodSchema(() => z.strictObject({ serverId: id }));
export const MachineAddLocalStartInputSchema = lazyZodSchema(() => z.union([
  z.strictObject({ serverId: id, reconsiderCli: z.optional(z.boolean()) }),
  z.strictObject({ serverId: id, purpose: z.literal('relay_repair') }),
]));
export const MachinePairingCreateOutputSchema = lazyZodSchema(() => z.strictObject({ pairId: id, link: id, expiresAtMs: z.number().check(z.int(), z.nonnegative()) }));
export const MachinePairingCancelInputSchema = lazyZodSchema(() => z.strictObject({ serverId: id, pairId: id }));
export const MachinePairingCancelOutputSchema = lazyZodSchema(() => z.strictObject({ pairId: id, outcome: z.enum(['cancelled', 'completion_won']) }));
export type MachineAddSshActionId = typeof MACHINE_ADD_SSH_ACTION_IDS[number];
export const MachineAddSshStartInputSchema = lazyZodSchema(() => z.union([z.strictObject({ serverId: id, host: id, username: z._default(z.string(), ''),
  port: z.optional(z.number().check(z.int(), z.minimum(1), z.maximum(65535))), authMode: z._default(RemoteHostAuthModeV1Schema, 'agent'),
  identityFilePath: z.optional(z.string()), enrollmentIdentity: z.optional(ManagedMachineEnrollmentIdentityV1Schema),
}), z.strictObject({ serverId: id, ...savedSshHost,
  enrollmentIdentity: z.optional(ManagedMachineEnrollmentIdentityV1Schema),
})]));
export const MachineAddSshTaskInputSchema = lazyZodSchema(() => z.strictObject({ taskId: id }));
export const MachineAddSshCancelInputSchema = lazyZodSchema(() => z.strictObject({ taskId: z.optional(id) }));
export const MachineAddSshAnswerSchema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('ssh.password') }),
  z.strictObject({ kind: z.literal('administrator.establish'), promptId: id }),
  z.strictObject({ kind: z.literal('ssh.trustHost'), trusted: z.boolean() }),
  z.strictObject({ kind: z.literal('ssh.replaceHostKey'), trusted: z.boolean() }),
  z.strictObject({ kind: z.literal('auth.approveRemoteProvisioning'), approved: z.boolean() }),
  z.strictObject({ kind: z.literal('daemon.replaceRemoteBackgroundServices'), replaceExistingServices: z.boolean() }),
  z.strictObject({ kind: z.literal('releaseChannel.switchDefaultForSetup'), switchDefaultReleaseChannel: z.boolean() }),
]));
export const MachineAddSshRespondInputSchema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(MachineAddSshTaskInputSchema, { answer: MachineAddSshAnswerSchema })));
export const MachineAddSshTaskOutputSchema = lazyZodSchema(() => z.strictObject({ taskId: id }));
export const MachineAddSshCancelOutputSchema = lazyZodSchema(() => z.union([
  MachineAddSshTaskOutputSchema, z.strictObject({ pendingCanceled: z.literal(true) }),
]));
export const MachineAddSshStatusOutputSchema = lazyZodSchema(() => z.strictObject({ taskId: id, status: z.enum(['running', 'canceling', 'succeeded', 'failed', 'canceled']),
  currentStepId: z.nullable(z.string()), awaitingInput: z.boolean(),
  prompt: z.nullable(z.strictObject({ kind: id, message: z.string(), fingerprint: z.optional(z.string()), existingFingerprint: z.optional(z.nullable(z.string())),
    target: z.optional(z.string()), publicKey: z.optional(z.nullable(z.string())), promptId: z.optional(id), administratorUsername: z.optional(id), requiresPresentUser: z.boolean() })),
  machineId: z.nullable(z.string()), errorCode: z.nullable(z.string()),
}));
export const MACHINE_ADD_SSH_INPUT_SCHEMAS = {
  'machines.add.ssh.start': MachineAddSshStartInputSchema, 'machines.add.ssh.status': MachineAddSshTaskInputSchema,
  'machines.add.ssh.respond': MachineAddSshRespondInputSchema, 'machines.add.ssh.cancel': MachineAddSshCancelInputSchema,
} as const;

const clientSurfaces = { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: false } as const;
const namedHomeClientAction = {
  safety: 'safe', sideEffectClass: 'write', executionPlacement: 'client', requiredAuthority: 'account_automation',
  placements: [], surfaces: { ...clientSurfaces, ui: false }, cli: { commands: [] },
  requireClientId: true, approval: { result: 'required' },
} satisfies Partial<PreNormalizedActionSpec>;
// SSH and setup-command Actions run in the client's SSH bridge / web command; the CLI adds Machines through its own native installer (58d §D3).
const setupClientSurfaces = { ...clientSurfaces, cli: false } as const;
function createMachineConnectionActionSpecs() {
  return [
  {
    id: MACHINE_SECURITY_INSPECT_ACTION_ID_V1, title: 'Inspect Machine security',
    description: 'Read the Machine’s observed security grade, coverage and repair hints. Open any repair through its own reviewed Action.',
    approval: { result: 'required' }, approvalScope: 'machine',
    safety: 'safe', sideEffectClass: 'read', executionPlacement: 'machine', placements: [],
    surfaces: clientSurfaces,
    bindings: { mcpToolName: 'machines_security_inspect', rpcMethod: RPC_METHODS.MACHINES_SECURITY_INSPECT },
    cli: { commands: [{ path: ['machines', 'security', 'inspect'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: MachineSecurityInspectInputV1Schema, outputSchema: MachineSecurityInspectResultV1Schema,
    invocationServerIdForInput: actionInputServerId(MachineSecurityInspectInputV1Schema, input => input.serverId),
    inputHints: { description: 'See the Machine’s security status, which checks ran and how to address reported problems.', fields: [{ path: 'serverId', title: 'Home ID', widget: 'text' },
      { path: 'machineId', title: 'Machine ID', widget: 'text', required: true }] },
  },
  {
    id: MACHINE_DOCTOR_SNAPSHOT_ACTION_ID, returnsContent: 'none', title: 'Read Machine Doctor',
    description: 'Read the fresh Machine Doctor snapshot for one Machine. Shared Machine Use omits private inventory and Account identity.',
    approvalPolicy: { agentDefault: 'authority', directSurfaces: ['mcp'] }, approval: { result: 'required' },
    safety: 'safe', sideEffectClass: 'read', executionPlacement: 'machine', placements: [],
    surfaces: clientSurfaces,
    bindings: { mcpToolName: 'machines_doctor_snapshot', rpcMethod: RPC_METHODS.MACHINES_DOCTOR_SNAPSHOT },
    cli: { commands: [{ path: ['machines', 'doctor', 'snapshot'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: MachineDoctorSnapshotActionInputV1Schema, outputSchema: MachineDoctorSnapshotActionResultV1Schema,
    invocationServerIdForInput: actionInputServerId(MachineDoctorSnapshotActionInputV1Schema, input => input.serverId),
    inputHints: { description: 'Read diagnostic details for the selected Machine. Shared access shows a limited view.', fields: [{ path: 'serverId', title: 'Home ID', widget: 'text' },
      { path: 'machineId', title: 'Machine ID', widget: 'text', required: true }] },
  },
  {
    id: MACHINE_ACTIVITY_LIST_ACTION_ID, returnsContent: 'none', title: 'List Fleet Activity',
    description: 'Read a page of deployment receipts and Machine operations visible to this Account.',
    approvalPolicy: { agentDefault: 'authority', directSurfaces: ['mcp'] }, approval: { result: 'required' },
    safety: 'safe', sideEffectClass: 'read', executionPlacement: 'account', placements: [],
    surfaces: clientSurfaces, bindings: { mcpToolName: 'machines_activity_list' },
    cli: { commands: [{ path: ['machines', 'activity', 'list'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: MachineActivityListActionInputV1Schema, outputSchema: DeploymentActivityPageV1Schema,
    invocationServerIdForInput: actionInputServerId(MachineActivityListActionInputV1Schema, input => input.serverId),
    inputHints: { description: 'Read a page of deployment receipts and Machine operations visible to this Account.', fields: [{ path: 'serverId', title: 'Home ID', widget: 'text' },
      { path: 'limit', title: 'Page size', widget: 'number', required: true },
      { path: 'cursor', title: 'Continuation cursor', widget: 'json' }] },
  },
  {
    id: 'machines.capabilities.detect', approval: { result: 'none' }, title: 'Refresh machine Tools',
    description: 'Run the Tools Check again operation and return refresh status. Capability facts remain in the existing cache and inventory readers.',
    safety: 'safe', sideEffectClass: 'read', executionPlacement: 'machine', placements: [],
    surfaces: { ui: true, cli: true, agent: true, mcp: true, voice: false, rpc: false },
    bindings: { mcpToolName: 'machines_capabilities_detect', rpcMethod: RPC_METHODS.CAPABILITIES_DETECT },
    cli: { commands: [{ path: ['machines', 'capabilities', 'detect'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: MACHINE_PAGE_ACTION_INPUT_SCHEMAS['machines.capabilities.detect'], outputSchema: MACHINE_PAGE_ACTION_OUTPUT_SCHEMAS['machines.capabilities.detect'],
    invocationServerIdForInput: actionInputServerId(MACHINE_PAGE_ACTION_INPUT_SCHEMAS['machines.capabilities.detect'], input => input.serverId),
    inputHints: { description: 'Run Tools Check again and see whether the Machine’s tool information refreshed.', fields: [{ path: 'serverId', title: 'Home ID', widget: 'text' }, { path: 'machineId', title: 'Machine ID', widget: 'text', required: true }] },
  },
  {
    id: 'machines.runs.list', approval: {result: 'none'}, title: 'List machine run markers',
    description: 'Read existing daemon run and process markers. Manage sees the Machine inventory; Use sees only its attributed work. Requester Session Run reads remain separate.',
    safety: 'safe', sideEffectClass: 'read', executionPlacement: 'machine', placements: [],
    surfaces: { ui: true, cli: true, agent: true, mcp: true, voice: false, rpc: true },
    bindings: { mcpToolName: 'machines_runs_list', rpcMethod: RPC_METHODS.DAEMON_EXECUTION_RUNS_LIST },
    cli: { commands: [{ path: ['machines', 'runs', 'list'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: MACHINE_PAGE_ACTION_INPUT_SCHEMAS['machines.runs.list'], outputSchema: MACHINE_PAGE_ACTION_OUTPUT_SCHEMAS['machines.runs.list'],
    invocationServerIdForInput: actionInputServerId(MACHINE_PAGE_ACTION_INPUT_SCHEMAS['machines.runs.list'], input => input.serverId),
    inputHints: { description: 'See existing runs and process markers you can access on this Machine.', fields: [{ path: 'serverId', title: 'Home ID', widget: 'text' }, { path: 'machineId', title: 'Machine ID', widget: 'text', required: true }] },
  },
  {
    id: 'machines.metadata.update', approvalPolicy: { agentDefault: 'authority', requiredSurfaces: ['plugin'], directSurfaces: ['mcp'] }, approval: {result: 'required'}, title: 'Update machine details',
    description: 'Change the machine name or Windows session launch mode through versioned Machine metadata.',
    safety: 'safe', sideEffectClass: 'write', executionPlacement: 'client', placements: [],
    surfaces: { ui: true, cli: true, agent: true, mcp: true, voice: false, rpc: false },
    bindings: { mcpToolName: 'machines_metadata_update' },
    cli: { commands: [{ path: ['machines', 'metadata', 'update'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: MACHINE_PAGE_ACTION_INPUT_SCHEMAS['machines.metadata.update'], outputSchema: MACHINE_PAGE_ACTION_OUTPUT_SCHEMAS['machines.metadata.update'],
    invocationServerIdForInput: actionInputServerId(MACHINE_PAGE_ACTION_INPUT_SCHEMAS['machines.metadata.update'], input => input.serverId),
    inputHints: { description: 'Change the machine name or Windows session launch mode through versioned Machine metadata.', fields: [
      { path: 'serverId', title: 'Home ID', widget: 'text' }, { path: 'machineId', title: 'Machine ID', widget: 'text', required: true },
      { path: 'expectedVersion', title: 'Metadata version', widget: 'text' }, { path: 'patch', title: 'Changes', widget: 'json', required: true },
    ] },
  },
  {
    id: MACHINE_HOME_CLIENT_CERTIFICATE_SET_ACTION_ID_V1,
    title: 'Set machine Home certificate files',
    description: 'Bind or remove a client certificate and private key file for the Home on the selected Machine.',
    safety: 'danger', sideEffectClass: 'danger', changesAccount: true, executionPlacement: 'machine', placements: [],
    originalExecution: { daemonIngressSurfaces: ['ui', 'cli'], machineAdmission: 'custodian_only' },
    approval: { result: 'required' }, approvalScope: 'machine', approvalPolicy: { uiConfirmation: 'policy' },
    approvalInputCustody: 'live_only',
    projectObservationInput: redactObservationInputPaths('credential.certificatePath', 'credential.keyPath'),
    surfaces: { ui: true, cli: true, agent: true, mcp: true, voice: false, rpc: false },
    bindings: { mcpToolName: 'machines_home_client_certificate_set' },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: MachineHomeClientCertificateSetInputV1Schema, outputSchema: MachineHomeClientCertificateSetOutputV1Schema,
    invocationServerIdForInput: actionInputServerId(MachineHomeClientCertificateSetInputV1Schema, input => input.serverId),
    inputHints: { fields: [
      { path: 'machineId', title: 'Machine ID', widget: 'text', required: true },
      { path: 'credential', title: 'Local certificate and key file paths', widget: 'json', required: true,
        description: 'Supply certificatePath and keyPath on this Machine, or null to remove the binding.' },
    ] },
  },
  {
    id: 'machines.daemon.stop', approvalPolicy: { uiConfirmation: 'direct' }, approval: {result: 'required'}, title: 'Stop machine daemon',
    description: 'Stop the daemon on this machine through its existing stop RPC.',
    safety: 'danger', sideEffectClass: 'danger', changesAccount: true, executionPlacement: 'machine', placements: [],
    surfaces: { ui: true, cli: true, agent: true, mcp: true, voice: false, rpc: false },
    bindings: { mcpToolName: 'machines_daemon_stop' },
    cli: { commands: [{ path: ['machines', 'daemon', 'stop'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: MACHINE_PAGE_ACTION_INPUT_SCHEMAS['machines.daemon.stop'], outputSchema: MACHINE_PAGE_ACTION_OUTPUT_SCHEMAS['machines.daemon.stop'],
    invocationServerIdForInput: actionInputServerId(MACHINE_PAGE_ACTION_INPUT_SCHEMAS['machines.daemon.stop'], input => input.serverId),
    inputHints: { description: 'Stop Happier’s background service on the selected Machine.', fields: [{ path: 'serverId', title: 'Home ID', widget: 'text' }, { path: 'machineId', title: 'Machine ID', widget: 'text', required: true }] },
  },
  {
    id: 'machines.remove', approval: {result: 'required'}, titleKey: "machine.actions.removeMachine", title: 'Remove machine',
    irreversible: true,
    description: 'Revoke the machine from its Home and clean up its Provider state.',
    safety: 'danger', sideEffectClass: 'danger', changesAccount: true, executionPlacement: 'account', placements: [],
    surfaces: { ui: true, cli: true, agent: true, mcp: true, voice: false, rpc: false },
    bindings: { mcpToolName: 'machines_remove' },
    cli: { commands: [{ path: ['machines', 'remove'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: MACHINE_PAGE_ACTION_INPUT_SCHEMAS['machines.remove'], outputSchema: MACHINE_PAGE_ACTION_OUTPUT_SCHEMAS['machines.remove'],
    accountAuthorityRetirementStatuses: machineRemovalRetirementStatuses,
    projectAccountAuthorityRetirementStatus: projectMachineRemovalRetirementStatus,
    invocationServerIdForInput: actionInputServerId(MACHINE_PAGE_ACTION_INPUT_SCHEMAS['machines.remove'], input => input.serverId),
    inputHints: { description: 'Revoke the machine from its Home and clean up its Provider state.', fields: [{ path: 'serverId', title: 'Home ID', widget: 'text' }, { path: 'machineId', title: 'Machine ID', widget: 'text', required: true }] },
  },
  {
    id: MACHINE_CLI_UPDATE_REMOTE_ACTION_ID_V1, title: 'Update Happier CLI on a Machine',
    description: 'Ask the exact Machine to update its managed Happier CLI on its current release channel. Acceptance means the updater started. The Machine reports activation or rollback after reconnecting.',
    approval: { result: 'required' }, approvalScope: 'machine', approvalPolicy: { uiConfirmation: 'policy' },
    confirmVerb: { key: 'common.update', fallback: 'Update' },
    safety: 'danger', sideEffectClass: 'danger', changesAccount: true, executionPlacement: 'machine', placements: [],
    surfaces: clientSurfaces,
    bindings: { mcpToolName: 'machines_cli_update_remote', rpcMethod: RPC_METHODS.MACHINES_CLI_UPDATE_REMOTE },
    cli: { acceptsServerId: true, commands: [{ path: ['machines', 'cli', 'update'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: MachineCliUpdateRemoteInputV1Schema, outputSchema: MachineCliUpdateRemoteOutputV1Schema,
    invocationServerIdForInput: actionInputServerId(MachineCliUpdateRemoteInputV1Schema, input => input.serverId),
    inputHints: { description: 'Ask a Machine to start updating its Happier CLI on its current release channel.', fields: [{ path: 'serverId', title: 'Home ID', widget: 'text' },
      { path: 'machineId', title: 'Machine ID', widget: 'text', required: true }] },
  },
  {
    id: 'machines.capabilities.install', approval: {result: 'required'}, title: 'Install machine capability',
    description: 'Install, update, or reinstall one installable dependency through the machine daemon capability owner.',
    safety: 'danger', sideEffectClass: 'danger', changesAccount: true, executionPlacement: 'machine', placements: [],
    surfaces: { ui: true, cli: true, agent: true, mcp: true, voice: false, rpc: false },
    bindings: { mcpToolName: 'machines_capabilities_install', rpcMethod: RPC_METHODS.CAPABILITIES_INVOKE },
    cli: { commands: [{ path: ['machines', 'capabilities', 'install'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: MachineCapabilityInstallInputSchema, outputSchema: MachineCapabilityInstallOutputSchema,
    invocationServerIdForInput: actionInputServerId(MachineCapabilityInstallInputSchema, input => input.serverId),
    inputHints: { description: 'Install, update or reinstall a supported Machine dependency.', fields: [
      { path: 'serverId', title: 'Home ID', widget: 'text' }, { path: 'machineId', title: 'Machine ID', widget: 'text', required: true },
      { path: 'capabilityId', title: 'Installable capability ID', widget: 'text', required: true },
      { path: 'method', title: 'Install or upgrade', widget: 'select', required: true,
        options: [{ value: 'install', label: 'Install or reinstall' }, { value: 'upgrade', label: 'Upgrade' }] },
    ] },
  },
  {
    id: 'machines.replacement.set', approvalPolicy: { uiConfirmation: 'direct' }, approval: {result: 'required'}, title: 'Replace a machine',
    description: 'Mark a machine as replaced by another machine through its existing Home enrollment owner.',
    safety: 'danger', sideEffectClass: 'danger', changesAccount: true, executionPlacement: 'account', placements: [],
    surfaces: { ui: true, cli: true, agent: true, mcp: true, voice: false, rpc: false },
    bindings: { mcpToolName: 'machines_replacement_set' },
    serverTransport: { method: 'POST', path: '/v1/machines/:machineId/replacement' },
    cli: { commands: [{ path: ['machines', 'replacement', 'set'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: MachineReplacementSetInputSchema, outputSchema: MachineReplacementOutputSchema,
    invocationServerIdForInput: actionInputServerId(MachineReplacementSetInputSchema, input => input.serverId),
    inputHints: { description: 'Mark a machine as replaced by another machine through its existing Home enrollment owner.', fields: [
      { path: 'serverId', title: 'Home ID', widget: 'text' }, { path: 'machineId', title: 'Machine ID', widget: 'text', required: true },
      { path: 'replacementMachineId', title: 'Replacement Machine ID', widget: 'text', required: true },
      { path: 'confirmActiveOldMachine', title: 'Confirm replacement of an active machine', widget: 'boolean' },
    ] },
  },
  {
    id: 'machines.replacement.clear', approvalPolicy: { uiConfirmation: 'direct' }, approval: {result: 'required'}, title: 'Undo machine replacement',
    description: 'Clear a machine replacement through the same Home enrollment owner.',
    safety: 'danger', sideEffectClass: 'danger', changesAccount: true, executionPlacement: 'account', placements: [],
    surfaces: { ui: true, cli: true, agent: true, mcp: true, voice: false, rpc: false },
    bindings: { mcpToolName: 'machines_replacement_clear' },
    serverTransport: { method: 'DELETE', path: '/v1/machines/:machineId/replacement' },
    cli: { commands: [{ path: ['machines', 'replacement', 'clear'], visibility: 'canonical' }] },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: MachineReplacementClearInputSchema, outputSchema: MachineReplacementOutputSchema,
    invocationServerIdForInput: actionInputServerId(MachineReplacementClearInputSchema, input => input.serverId),
    inputHints: { description: 'Clear the saved replacement for the selected Machine.', fields: [{ path: 'serverId', title: 'Home ID', widget: 'text' }, { path: 'machineId', title: 'Machine ID', widget: 'text', required: true }] },
  },
  {
    id: 'machines.add.local.start', approval: { result: 'required' }, title: 'Set up this computer',
    description: 'Set up or repair the answering desktop computer on its focused signed-in Home. Native setup inputs and Account-move consent remain private to that App.',
    safety: 'danger', sideEffectClass: 'danger', executionPlacement: 'client', placements: [], surfaces: clientSurfaces, cli: { commands: [] },
    bindings: { mcpToolName: 'machines_add_local_start' },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: MachineAddLocalStartInputSchema, outputSchema: MachineAddSshTaskOutputSchema,
    inputHints: { description: 'Set up or repair the answering desktop computer on its focused signed-in Home. Native setup inputs and Account-move consent remain private to that App.', fields: [{ path: 'serverId', title: 'Home ID', widget: 'text', required: true },
      { path: 'reconsiderCli', title: 'Ask who manages the command line again', widget: 'boolean' },
      { path: 'purpose', title: 'Relay repair only', widget: 'text' }] },
  },
  {
    id: 'machines.add.local.cancel', approval: { result: 'required' }, approvalPolicy: { agentDefault: 'authority', directSurfaces: ['mcp'] }, title: 'Cancel this computer setup',
    description: 'Cancel a retained local enrollment, relay repair, or command-line change. Omit taskId to cancel a pending Add setup start.',
    safety: 'safe', sideEffectClass: 'write', executionPlacement: 'client', placements: [], surfaces: clientSurfaces, cli: { commands: [] },
    bindings: { mcpToolName: 'machines_add_local_cancel' },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: MachineAddSshCancelInputSchema, outputSchema: MachineAddSshCancelOutputSchema,
    inputHints: { description: 'Cancel a retained local enrollment, relay repair, or command-line change. Omit taskId to cancel a pending Add setup start.', fields: [{ path: 'taskId', title: 'Task ID', widget: 'text' }] },
  },
  {
    id: 'machines.add.ssh.start', approval: {result: 'required'}, title: 'Add machine over SSH',
    description: 'Start SSH setup on the focused signed-in Home using a target or saved host. Credentials stay in private task custody or are resolved from the captured saved host; they are never Action arguments.',
    safety: 'danger', sideEffectClass: 'danger', executionPlacement: 'client', placements: [], surfaces: setupClientSurfaces,
    bindings: { mcpToolName: 'machines_add_ssh_start' }, inputSchema: MachineAddSshStartInputSchema, outputSchema: MachineAddSshTaskOutputSchema,
    inputHints: { description: 'Start adding a Machine to this Home over SSH.', fields: [{ path: 'serverId', title: 'Home ID', widget: 'text', required: true }, { path: 'host', title: 'SSH host', widget: 'text' },
      { path: 'savedHostId', title: 'Saved host ID', widget: 'text' }, { path: 'expectedHostRevision', title: 'Saved host catalog revision', widget: 'text' },
      { path: 'username', title: 'SSH user', widget: 'text' }, { path: 'port', title: 'SSH port', widget: 'text' }, { path: 'authMode', title: 'Authentication', widget: 'text' },
      { path: 'identityFilePath', title: 'Identity file', widget: 'text' }, { path: 'enrollmentIdentity', title: 'Enrollment identity', widget: 'json' }] },
  },
  {
    id: 'machines.add.ssh.status', approval: {result: 'required'}, title: 'Read SSH machine setup', description: 'Read the retained SSH setup task and its current prompt. Task success is not proof of Home feed arrival.',
    safety: 'safe', sideEffectClass: 'read', executionPlacement: 'client', placements: [], surfaces: setupClientSurfaces,
    bindings: { mcpToolName: 'machines_add_ssh_status' }, inputSchema: MachineAddSshTaskInputSchema, outputSchema: MachineAddSshStatusOutputSchema,
    inputHints: { description: 'See the current state and prompt for the SSH setup.', fields: [{ path: 'taskId', title: 'Task ID', widget: 'text', required: true }] },
  },
  {
    id: 'machines.add.ssh.respond', approval: {result: 'required'}, title: 'Answer SSH setup prompt', description: 'Answer the exact current SSH setup prompt; trust and service changes are never accepted implicitly.',
    safety: 'danger', sideEffectClass: 'danger', executionPlacement: 'client', placements: [], surfaces: setupClientSurfaces,
    bindings: { mcpToolName: 'machines_add_ssh_respond' }, inputSchema: MachineAddSshRespondInputSchema, outputSchema: MachineAddSshTaskOutputSchema,
    inputHints: { description: 'Respond to the current prompt while setting up a Machine over SSH.', fields: [{ path: 'taskId', title: 'Task ID', widget: 'text', required: true }, { path: 'answer', title: 'Prompt answer', widget: 'json', required: true }] },
  },
  {
    id: 'machines.add.ssh.cancel', approval: {result: 'required'}, title: 'Cancel SSH machine setup', description: 'Cancel the retained SSH task through its existing system-task owner. Omit taskId to cancel its pending native start.',
    safety: 'safe', sideEffectClass: 'write', executionPlacement: 'client', placements: [], surfaces: setupClientSurfaces,
    bindings: { mcpToolName: 'machines_add_ssh_cancel' }, inputSchema: MachineAddSshCancelInputSchema, outputSchema: MachineAddSshCancelOutputSchema,
    inputHints: { description: 'Request cancellation of the current or pending SSH setup.', fields: [{ path: 'taskId', title: 'Task ID', widget: 'text' }] },
  },
  {
    id: 'homes.reconnect', approval: { result: 'required' }, title: 'Retry the focused Home connection',
    description: 'Retry the current Home through its existing connection recovery owner. This does not switch device focus to another Home.',
    safety: 'safe', sideEffectClass: 'write', executionPlacement: 'client', placements: [], surfaces: clientSurfaces, cli: { commands: [] },
    bindings: { mcpToolName: 'homes_reconnect' }, inputSchema: HomeReconnectInputSchema, outputSchema: HomeReconnectOutputSchema,
    inputHints: { description: 'Retry the connection to the current Home while keeping it selected.', fields: [{ path: 'serverId', title: 'Focused Home ID', widget: 'text', required: true }] },
  },
  {
    id: 'homes.connect', approval: { result: 'required' }, title: 'Connect a Home by address',
    description: 'Check and save a Home address, returning the canonical connection outcome. Device focus stays with the current Home.',
    safety: 'safe', sideEffectClass: 'write', executionPlacement: 'client', placements: [], surfaces: clientSurfaces, cli: { commands: [] },
    bindings: { mcpToolName: 'homes_connect' }, inputSchema: HomeConnectInputSchema, outputSchema: HomeConnectOutputSchema,
    inputHints: { description: 'Check a Home address and save it to your connections.', fields: [{ path: 'address', title: 'Home address', widget: 'text', required: true },
      { path: 'displayName', title: 'Home name', widget: 'text' },
      { path: 'acceptInsecureHttp', title: 'Accept insecure HTTP', widget: 'boolean' },
      { path: 'acceptCanonicalUrl', title: 'Use the advertised canonical address', widget: 'boolean' }] },
  },
  {
    ...HOME_DEVICE_CERTIFICATE_ACTIONS.delivery,
    id: HOME_DEVICE_CERTIFICATE_ACTIONS.ids.replace, approval: { result: 'required' }, title: 'Replace Home client certificate',
    description: 'Verify the identity selected on this device and associate it with the saved Home’s HTTPS origin.',
    safety: 'danger', sideEffectClass: 'write', placements: [],
    inputSchema: HomeClientCertificateChangeInputSchema, outputSchema: HomeClientCertificateChangeOutputSchema,
    inputHints: { description: 'Replace the certificate association for the saved Home address.', fields: [
      { path: 'address', title: 'Home address', widget: 'text', required: true },
    ] },
  },
  {
    ...HOME_DEVICE_CERTIFICATE_ACTIONS.delivery,
    id: HOME_DEVICE_CERTIFICATE_ACTIONS.ids.remove, approval: { result: 'required' }, title: 'Remove Home client certificate',
    description: 'Remove this device’s certificate association for the saved Home’s HTTPS origin.',
    approvalPolicy: { uiConfirmation: 'policy' },
    safety: 'danger', sideEffectClass: 'write', placements: [],
    inputSchema: HomeClientCertificateChangeInputSchema, outputSchema: HomeClientCertificateChangeOutputSchema,
    inputHints: { description: 'Remove the certificate association for the saved Home address.', fields: [
      { path: 'address', title: 'Home address', widget: 'text', required: true },
    ] },
  },
  {
    ...namedHomeClientAction,
    id: HOME_SWITCH_ACTION_ID_V1, title: 'Switch Home on a connected client',
    description: 'Focus a saved Home on the named client. The client acknowledges acceptance before switching and shows the outcome on the device.',
    bindings: { mcpToolName: 'homes_switch' }, inputSchema: HomeSwitchOnClientInputSchema, outputSchema: HomeClientSelectionAcceptedSchema,
    inputHints: { description: 'Switch the selected app to a Home you saved on that device.', fields: [{ path: 'targetHomeId', title: 'Saved Home ID', widget: 'text', required: true }] },
  },
  {
    ...namedHomeClientAction,
    id: HOME_FORGET_ACTION_ID_V1, title: 'Forget Home on a connected client',
    description: 'Ask the named client to confirm forgetting a saved Home. Acceptance follows confirmation. The device shows the outcome.',
    bindings: { mcpToolName: 'homes_forget' }, inputSchema: HomeForgetOnClientInputSchema, outputSchema: HomeClientSelectionAcceptedSchema,
    inputHints: { description: 'Ask to remove a saved Home from the selected app after confirmation on that device.', fields: [{ path: 'targetHomeId', title: 'Saved Home ID', widget: 'text', required: true }] },
  },
  {
    ...namedHomeClientAction,
    id: HOME_CONNECT_AND_FOCUS_ACTION_ID_V1, title: 'Connect and focus a Home on a connected client',
    description: 'Check and save a Home address on the named client, then acknowledge the focus request before switching.',
    bindings: { mcpToolName: 'homes_connect_and_focus' }, inputSchema: HomeConnectAndFocusInputSchema, outputSchema: HomeConnectAndFocusOutputSchema,
    inputHints: { description: 'Check a Home address, save it on the selected app and switch to it.', fields: [{ path: 'address', title: 'Home address', widget: 'text', required: true }] },
  },
  {
    id: PERSONAL_HOME_CREATE_ACTION_ID_V1, title: 'Create a personal Home',
    description: 'Start Personal Home setup on the answering desktop or install it over SSH. Use a saved SSH host and its catalog revision, or enter an SSH alias or address and choose an authentication method. The desktop handles SSH trust and credential prompts.',
    approval: { result: 'required' }, approvalPolicy: { agentDefault: 'authority' },
    safety: 'danger', sideEffectClass: 'write', executionPlacement: 'client', placements: [], surfaces: setupClientSurfaces,
    bindings: { mcpToolName: 'homes_personal_create' },
    toolExposure: { agent: 'discoverable_only', mcp: 'discoverable_only' },
    inputSchema: PersonalHomeCreateInputSchema, outputSchema: PersonalHomeCreateOutputSchema,
    inputHints: { description: 'Set up a personal Home on this desktop or on a selected SSH host.', fields: [
      { path: 'method', title: 'Install on', widget: 'select', required: true,
        options: [{ value: 'this_computer', label: 'This computer' }, { value: 'ssh', label: 'Over SSH' }] },
      { path: 'savedHostId', title: 'Saved host ID', widget: 'text', visibleWhen: { op: 'eq', path: 'method', value: 'ssh' } },
      { path: 'expectedHostRevision', title: 'Saved host catalog revision', widget: 'number', visibleWhen: { op: 'eq', path: 'method', value: 'ssh' } },
      { path: 'host', title: 'SSH host or alias', widget: 'text', visibleWhen: { op: 'eq', path: 'method', value: 'ssh' } },
      { path: 'username', title: 'SSH user', widget: 'text', visibleWhen: { op: 'eq', path: 'method', value: 'ssh' } },
      { path: 'port', title: 'SSH port', widget: 'number', visibleWhen: { op: 'eq', path: 'method', value: 'ssh' } },
      { path: 'authMode', title: 'SSH authentication', widget: 'select', visibleWhen: { op: 'eq', path: 'method', value: 'ssh' },
        options: [{ value: 'agent', label: 'SSH agent' }, { value: 'keyfile', label: 'Key file' }, { value: 'password', label: 'Password prompt' }] },
      { path: 'identityFilePath', title: 'SSH identity file path', widget: 'text', visibleWhen: { op: 'eq', path: 'authMode', value: 'keyfile' } },
    ] },
  },
  {
    id: 'machines.add.command', approval: {result: 'required'}, title: 'Prepare machine setup command',
    description: 'Get the existing SSH or another-computer setup command for a saved Home. This does not install or connect the machine.',
    safety: 'safe', sideEffectClass: 'read', executionPlacement: 'client', placements: [], surfaces: setupClientSurfaces,
    bindings: { mcpToolName: 'machines_add_command' }, inputSchema: MachineAddCommandInputSchema, outputSchema: MachineAddCommandOutputSchema,
    inputHints: { description: 'Get the existing SSH or another-computer setup command for a saved Home. This does not install or connect the machine.', fields: [{ path: 'serverId', title: 'Home ID', widget: 'text', required: true },
      { path: 'method', title: 'Setup method', widget: 'select', required: true, options: [{ value: 'another_computer', label: 'Another computer' }, { value: 'ssh', label: 'SSH' }] },
      { path: 'os', title: 'Operating system', widget: 'select', required: true, options: [{ value: 'macos', label: 'macOS' }, { value: 'linux', label: 'Linux' }, { value: 'windows', label: 'Windows' }] },
      { path: 'host', title: 'SSH host', widget: 'text' }, { path: 'username', title: 'SSH user', widget: 'text' },
      { path: 'port', title: 'SSH port', widget: 'text' }, { path: 'authMode', title: 'SSH authentication', widget: 'text' }, { path: 'identityFilePath', title: 'Identity file', widget: 'text' }] },
  },
  {
    id: 'machines.pairing.create', approval: {result: 'required'}, title: 'Create link to add another computer',
    description: 'Issue a short-lived Home pairing link through the trusted device enrollment lifecycle. Keep this client running until the computer joins. When an agent asks, the approving person receives the link in their app; the agent never does.',
    // Owner decision 2026-11-23: agents may request it. Live-only result custody gives the bearer
    // only to the deciding person's app; the requester and approval history get the redacted projection.
    safety: 'danger', sideEffectClass: 'danger', executionPlacement: 'client', placements: [], surfaces: clientSurfaces, cli: { commands: [] },
    bindings: { mcpToolName: 'machines_pairing_create' }, inputSchema: MachinePairingCreateInputSchema, outputSchema: MachinePairingCreateOutputSchema,
    projectObservationOutput: value => {
      const pairId = id.safeParse(value !== null && typeof value === 'object' && 'pairId' in value ? value.pairId : undefined);
      return pairId.success ? { redacted: true, pairId: pairId.data } : { redacted: true };
    },
    approvalResultCustody: 'live_only',
    inputHints: { description: 'Make a link that adds another computer to a Home. It works for a short time; keep this device open until the computer has joined.',
      fields: [{ path: 'serverId', title: 'Home ID', widget: 'text', required: true }] },
  },
  {
    id: MACHINE_PAIRING_CANCEL_ACTION_ID_V1, approval: { result: 'required' }, approvalPolicy: { agentDefault: 'authority', directSurfaces: ['mcp'] },
    title: 'Cancel pairing link', description: 'Cancel a live pairing link on the app that issued it, using its pairing reference.',
    safety: 'safe', sideEffectClass: 'write', executionPlacement: 'client', placements: [], surfaces: clientSurfaces, cli: { commands: [] },
    bindings: { mcpToolName: 'machines_pairing_cancel' }, inputSchema: MachinePairingCancelInputSchema, outputSchema: MachinePairingCancelOutputSchema,
    inputHints: { description: 'Cancel the live pairing link from the app that issued it.', fields: [{ path: 'serverId', title: 'Home ID', widget: 'text', required: true },
      { path: 'pairId', title: 'Pairing reference', widget: 'text', required: true }] },
  },
  {
    id: 'machines.managed.bootstrap.respond', approval: { result: 'required' }, title: 'Answer managed machine installation prompt',
    description: 'Answer the current installation question for one managed machine through an answering client. The current resource, controller, task and exact question are rechecked before delivery.',
    safety: 'danger', sideEffectClass: 'danger', executionPlacement: 'client', placements: [], surfaces: clientSurfaces, cli: { commands: [] },
    bindings: { mcpToolName: 'machines_managed_bootstrap_respond' },
    inputSchema: MachineManagedInstallationRespondInputSchema, outputSchema: MachineAddSshTaskOutputSchema,
    approvalInputCustody: 'live_only', projectObservationInput: redactObservationInputPaths('password'),
    approvalPresentation: {
      projectInput: (value: unknown) => {
        const input = MachineManagedInstallationRespondInputSchema.parse(value);
        const { serverId, homeId, managedId, operationId, taskId, purpose } = input;
        return { serverId, homeId, managedId, operationId, taskId, purpose,
          ...(input.purpose === 'establish' ? { promptId: input.promptId } : {
            question: input.prompt.message, approved: input.approved,
            ...(input.prompt.kind === 'ssh.trustHost' || input.prompt.kind === 'ssh.replaceHostKey' ? {
              host: input.prompt.host, fingerprint: input.prompt.fingerprint,
              ...(input.prompt.existingFingerprint ? { existingFingerprint: input.prompt.existingFingerprint } : {}),
            } : {}),
          }),
        };
      },
      inputSchema: lazyZodSchema(() => z.strictObject({
        serverId: id, homeId: id, managedId: id, operationId: id, taskId: id,
        purpose: z.enum(['approve', 'establish']), question: z.optional(z.string()),
        approved: z.optional(z.boolean()), host: z.optional(z.string()), fingerprint: z.optional(z.string()),
        existingFingerprint: z.optional(z.string()), promptId: z.optional(id),
      })),
      inputHints: { fields: [
        { path: 'serverId', title: 'Home profile', widget: 'text', required: true },
        { path: 'homeId', title: 'Home identity', widget: 'text', required: true },
        { path: 'operationId', title: 'Creation operation ID', widget: 'text', required: true },
        { path: 'taskId', title: 'Installation task ID', widget: 'text', required: true },
        { path: 'purpose', title: 'Response purpose', widget: 'text', required: true },
        { path: 'promptId', title: 'Administrator prompt', widget: 'text' },
        { path: 'managedId', title: 'Machine', widget: 'text', required: true },
        { path: 'question', title: 'Installation question', widget: 'text' },
        { path: 'host', title: 'Host', widget: 'text' },
        { path: 'fingerprint', title: 'Fingerprint', widget: 'text' },
        { path: 'existingFingerprint', title: 'Previous fingerprint', widget: 'text' },
        { path: 'approved', title: 'Approve this installation step', widget: 'boolean' },
      ] },
      technicalInputPaths: ['serverId', 'homeId', 'operationId', 'taskId', 'purpose', 'promptId', 'approved'],
      codeInputPaths: ['fingerprint', 'existingFingerprint'],
      summary: () => 'Answer managed machine installation prompt.',
    },
    inputHints: { description: 'Answer the current setup question for the selected managed Machine.', fields: [
      { path: 'serverId', title: 'Home profile', widget: 'text', required: true },
      { path: 'homeId', title: 'Home identity', widget: 'text', required: true },
      { path: 'managedId', title: 'Managed machine ID', widget: 'text', required: true },
      { path: 'operationId', title: 'Creation operation ID', widget: 'text', required: true },
      { path: 'taskId', title: 'Installation task ID', widget: 'text', required: true },
      { path: 'purpose', title: 'Response purpose', widget: 'select', required: true,
        options: [{ value: 'approve', label: 'Approve installation step' }, { value: 'establish', label: 'Establish administrator' }] },
      { path: 'prompt', title: 'Current installation question', widget: 'json', required: true,
        visibleWhen: { op: 'eq', path: 'purpose', value: 'approve' } },
      { path: 'approved', title: 'Approve this installation step', widget: 'boolean', required: true,
        visibleWhen: { op: 'eq', path: 'purpose', value: 'approve' } },
      { path: 'promptId', title: 'Current administrator prompt', widget: 'text', required: true,
        visibleWhen: { op: 'eq', path: 'purpose', value: 'establish' } },
      { path: 'password', title: 'New administrator password', widget: 'secret', required: true,
        visibleWhen: { op: 'eq', path: 'purpose', value: 'establish' } },
    ] },
  },
] as const satisfies readonly PreNormalizedActionSpec[];
}

export const MACHINE_CONNECTION_ACTION_SPECS: ReturnType<typeof createMachineConnectionActionSpecs> = lazyActionSpecArray(createMachineConnectionActionSpecs);
