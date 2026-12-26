import {
  BackendTargetKeyV2InputSchema,
  parseBackendTargetKeyV2,
  resolveBundledAgentRoutingIdV1,
} from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import {
  findMachineAgentInventoryItemForTargetV1,
  MachinesAgentsListOutputSchema,
  resolveMachineAgentExecutionStateV1,
  type MachineAgentExecutionStateV1,
  type MachineAgentInventoryItem,
  type MachineAgentInventoryUnavailable,
} from '@happier-dev/protocol/capabilities/machineAgentInventory';
import { isMachineRequestReachabilityFailureV1 } from '@happier-dev/protocol/machines/machineReachabilityV1';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { readRpcErrorCode } from '@happier-dev/protocol/rpcErrors';
import {
  projectSessionCreationTargetPreparationRpcFailureV1,
  SessionCreationTargetPreparationResultV1Schema,
  type SessionCreationTargetPreparationResultV1,
} from '@happier-dev/protocol/sessions/creation/sessionCreationTargetPreparationV1';
import { readWorkspacePathSpellingV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';

import { resolveActiveServerAuthReadiness, type ActiveServerAuthReadiness } from '@/auth/resolveActiveServerAuthReadiness';
import { printJsonEnvelope, wantsJson } from '@/cli/output/jsonEnvelope';
import { configuration } from '@/configuration';
import { readDaemonPresenceForServerId } from '@/daemon/multiDaemon';
import type { StoredCredentials } from '@/persistence';
import { callExactMachineRpc, withSharedMachineRpcTransport } from '@/session/transport/rpc/machineRpc';
import { assertSessionCommandArguments } from './shared/assertSessionCommandArguments';
import { readSessionTargetFlags, resolveSessionCliPath } from './shared/readSessionTargetFlags';
import { SESSION_HELP_LINES } from './shared/sessionCommandUsage';

type CheckCode = NonNullable<ActiveServerAuthReadiness['credentialReason']>
  | Exclude<MachineAgentExecutionStateV1, 'ready' | 'unknown' | 'checking'>
  | MachineAgentInventoryUnavailable['reason']
  | Extract<MachineAgentInventoryItem['fit'], { kind: 'unknown' }>['reason']
  | 'machine_agent_inventory_unavailable'
  | Extract<SessionCreationTargetPreparationResultV1, { ok: false }>['code']
  | 'not_authenticated' | 'directory_creation_required' | 'machine_unavailable' | 'permission_denied' | 'access_denied';
type Check = Readonly<{ status: 'ready' | 'not_ready' | 'unknown'; code?: CheckCode }>;

const ready: Check = { status: 'ready' };
const notReady: Check = { status: 'not_ready' };
const unknown: Check = { status: 'unknown' };
const agentInventoryUnavailable: Check = { status: 'unknown', code: 'machine_agent_inventory_unavailable' };

function readPreflightTarget(argv: readonly string[]) {
  const usage = `Usage: ${SESSION_HELP_LINES.preflight}`;
  const valueFlags = ['--machine-id', '--path', '--agent', '--backend'];
  try {
    assertSessionCommandArguments(argv, {
      startIndex: 1, usage, booleanFlags: ['--json'], valueFlags, inlineValueFlags: valueFlags, maxPositionals: 0,
    });
    const { backendTargetKey, machineId, requestedDirectory } = readSessionTargetFlags(argv);
    const path = readWorkspacePathSpellingV1(requestedDirectory);
    if (path && machineId && backendTargetKey) {
      const target = parseBackendTargetKeyV2(BackendTargetKeyV2InputSchema.parse(backendTargetKey));
      const agentId = target.kind === 'agent'
        ? resolveBundledAgentRoutingIdV1(target.identity) ?? buildQualifiedPluginContributionKey(target.identity)
        : target.backendId;
      return { machineId, path, target, agentId };
    }
  } catch {
    // Keep argv and paths out of the structured error.
  }
  throw Object.assign(new Error(usage), { code: 'invalid_arguments', expectedFailure: true });
}

async function readWorkspace(input: Readonly<{
  credentials: StoredCredentials;
  machineId: string;
  path: string;
  signal?: AbortSignal;
}>): Promise<Readonly<{ machine: Check; workspace: Check }>> {
  try {
    const path = await resolveSessionCliPath(input.path, input.machineId);
    const raw = await callExactMachineRpc({
      credentials: input.credentials,
      machineId: input.machineId,
      method: RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT,
      request: { directory: { kind: 'path', path } },
      requireCurrentMachine: true,
      signal: input.signal,
    });
    const observation = SessionCreationTargetPreparationResultV1Schema.safeParse(raw);
    if (!observation.success) return { machine: unknown, workspace: unknown };
    const result = observation.data;
    if (!result.ok) return {
      machine: ready,
      workspace: { status: result.code === 'invalid_directory' ? 'not_ready' : 'unknown', code: result.code },
    };
    return { machine: ready, workspace: result.directoryCreationRequired
      ? { status: 'not_ready', code: 'directory_creation_required' } : ready };
  } catch (error) {
    input.signal?.throwIfAborted();
    const code = readRpcErrorCode(error);
    if (code === 'access_denied') {
      return { machine: { status: 'not_ready', code }, workspace: unknown };
    }
    const refusal = projectSessionCreationTargetPreparationRpcFailureV1(error);
    return {
      machine: isMachineRequestReachabilityFailureV1(error) ? { status: 'not_ready', code: 'machine_unavailable' } : unknown,
      workspace: refusal?.code === 'permission_denied' ? { status: 'not_ready', code: refusal.code } : unknown,
    };
  }
}

async function readAgent(input: Readonly<{
  credentials: StoredCredentials;
  target: ReturnType<typeof readPreflightTarget>;
  signal?: AbortSignal;
}>): Promise<Readonly<{ answered: boolean; agent: Check }>> {
  try {
    const { createCliMachineInventoryActionDeps } = await import('@/session/actions/cliActionDeps/machineInventory');
    const { machinesAgentsList } = createCliMachineInventoryActionDeps({ credentials: input.credentials }, {
      includeLatestVersion: false,
      callMachineAction: ({ machineId, method, request, signal }) => callExactMachineRpc({
        credentials: input.credentials, machineId, method, request, signal, requireCurrentMachine: true,
      }),
    });
    const { machineId, agentId, target } = input.target;
    const inventory = MachinesAgentsListOutputSchema.safeParse(await machinesAgentsList(
      { machineId, agentId }, { signal: input.signal },
    ));
    if (!inventory.success) return { answered: false, agent: agentInventoryUnavailable };
    const fact = findMachineAgentInventoryItemForTargetV1(inventory.data.items, target);
    if (!fact) {
      const probe = findMachineAgentInventoryItemForTargetV1(inventory.data.unavailable ?? [], target);
      return { answered: true, agent: { status: 'unknown', code: probe?.reason ?? 'missing_result' } };
    }
    const state = resolveMachineAgentExecutionStateV1({ ...fact, authenticationRequired: fact.signIn.status !== 'unknown' });
    switch (state) {
      case 'ready': return { answered: true, agent: ready };
      case 'needsSignIn':
      case 'notInstalled': return { answered: true, agent: { status: 'not_ready', code: state } };
      case 'unsupported': return { answered: true, agent: { status: 'unknown', code: state } };
      default: return { answered: true, agent: fact.fit?.kind === 'unknown'
        ? { status: 'unknown', code: fact.fit.reason } : agentInventoryUnavailable };
    }
  } catch (error) {
    input.signal?.throwIfAborted();
    return { answered: false, agent: readRpcErrorCode(error) === 'access_denied'
      ? { status: 'unknown', code: 'access_denied' } : agentInventoryUnavailable };
  }
}

export async function cmdSessionPreflight(
  argv: string[],
  deps: Readonly<{ readCredentialsFn: () => Promise<StoredCredentials | null>; signal?: AbortSignal }>,
): Promise<void> {
  const target = readPreflightTarget(argv);
  const serverId = configuration.activeServerId;
  const [auth, presence] = await Promise.all([
    resolveActiveServerAuthReadiness(deps).catch(() => null),
    readDaemonPresenceForServerId(serverId).catch(() => 'unverified' as const),
  ]);
  deps.signal?.throwIfAborted();
  const relayAuth: Check = auth?.authenticated ? ready
    : auth?.credentialState === 'missing' || auth?.credentialState === 'invalid'
      ? { status: 'not_ready', code: auth.credentialReason ?? 'not_authenticated' }
      : auth?.credentialReason ? { status: 'unknown', code: auth.credentialReason } : unknown;
  const localDaemon = presence === 'running' ? ready : presence === 'not_running' ? notReady : unknown;
  const credentials = auth?.authenticated ? auth.credentials : null;
  const remote = credentials ? await withSharedMachineRpcTransport(async () => {
    const [directory, inventory] = await Promise.all([
      readWorkspace({ ...target, credentials, signal: deps.signal }),
      readAgent({ target, credentials, signal: deps.signal }),
    ]);
    return {
      remoteMachine: inventory.answered ? ready : directory.machine,
      workspacePath: directory.workspace,
      agent: inventory.agent,
    };
  }) : { remoteMachine: unknown, workspacePath: unknown, agent: agentInventoryUnavailable };
  const data = { relayAuth, localDaemon, ...remote };
  const exitCode = [relayAuth, ...Object.values(remote)].every(check => check.status === 'ready') ? 0 : 1;
  if (wantsJson(argv)) {
    await printJsonEnvelope(exitCode === 0
      ? { ok: true, kind: 'session_preflight', data }
      : { ok: false, kind: 'session_preflight', error: { code: 'session_preflight_not_ready', checks: data } });
    return;
  }
  for (const [label, check] of Object.entries(data)) {
    console.log(`${label}: ${check.status}${check.code ? ` (${check.code})` : ''}`);
  }
  if (exitCode !== 0 && !process.exitCode) process.exitCode = exitCode;
}
