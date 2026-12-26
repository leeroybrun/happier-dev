import { AcpConfigOptionOverridesV1Schema } from '@happier-dev/protocol/sessions/metadata/overrides';
import { ConnectedServiceBindingsV2IngressSchema } from '@happier-dev/protocol/connect/connected-service-bindings';
import { ExternalActionRequestIdV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import type { SessionCapabilitySelectionV1 } from '@happier-dev/protocol/reach/sessionCapabilitySelectionV1';
import { SessionMcpSelectionAuthoringV1Schema } from '@happier-dev/protocol/mcp/servers/sessionSelectionV1';
import { SessionSpawnNewInputV2BaseSchema, type SessionSpawnNewInputV2 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import type { AcpConfigOptionOverridesV1, ConnectedServiceBindingsV2, SpawnConfigOptionValue } from '@happier-dev/protocol';

import { invalidCommandArguments, readCommandPositionals, readFlagValue, readRawFlagValue, hasFlag } from '@/cli/commands/shared/argvFlags';
import { resolveRequestedSessionDirectoryIntent } from '@/agent/runtime/resolveRequestedSessionDirectory';
import {
  parseConnectedServicesLaunchAuth,
  type ConnectedServicesLaunchAuthIntent,
} from '@/cli/connectedServicesLaunchAuth';
import { readProviderConnectionFlag } from '../shared/readProviderConnectionFlag';
import { assertSessionCommandArguments } from '../shared/assertSessionCommandArguments';
import { readSessionTargetFlags } from '../shared/readSessionTargetFlags';

/**
 * CLI argv projection only. `normalizeSessionCreateSpawnRequest` owns its
 * conversion into the strict canonical `SessionSpawnNewInputV2` Action input.
 */
export type SessionCreateSpawnRequest = Readonly<{
  directory: string;
  backendTargetKey: string | null;
  title?: string;
  initialInput?: Readonly<{ text: string }>;
  agentSessionStartupInstructionsV1?: SessionSpawnNewInputV2['agentSessionStartupInstructionsV1'];
  agentArgs?: SessionSpawnNewInputV2['agentArgs'];
  modelId?: string;
  providerConnectionId?: string | null;
  permissionMode?: string;
  agentModeId?: string;
  sessionConfigOptionOverrides?: AcpConfigOptionOverridesV1;
  configOptions?: Readonly<Record<string, SpawnConfigOptionValue>>;
  profileId?: string;
  projectContext?: SessionSpawnNewInputV2['projectContext'];
  approvalProfileId?: SessionSpawnNewInputV2['approvalProfileId'];
  environmentVariables?: Readonly<Record<string, string>>;
  connectedServices?: ConnectedServiceBindingsV2;
  capabilitySelection?: SessionCapabilitySelectionV1;
  /** CLI names only; resolved to canonical IDs before Action dispatch. */
  capabilitySelectionNames?: Readonly<{
    skills: Readonly<{ include: readonly string[]; exclude: readonly string[] }>;
    mcp: Readonly<{ include: readonly string[]; exclude: readonly string[] }>;
  }>;
  transcriptStorage?: 'persisted' | 'direct';
  terminal?: Readonly<Record<string, unknown>>;
  machineId?: string;
  serverId?: string;
  connectedServicesAuthIntent?: ConnectedServicesLaunchAuthIntent;
}>;

export type ParsedSessionCreateSpawnOptions = Readonly<{
  json: boolean;
  backendRaw: string;
  backendTargetKey: string | null;
  spawnAttemptId: string | null;
  resumeSpawnAttempt: boolean;
  spawnRequest: SessionCreateSpawnRequest;
}>;

function readRepeatedFlagValues(argv: readonly string[], flag: string): string[] {
  const values: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] !== flag) continue;
    const raw = argv[index + 1];
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (trimmed.length > 0) values.push(trimmed);
  }
  return values;
}

function parseConfigOptionValue(raw: string): SpawnConfigOptionValue {
  const trimmed = raw.trim();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed === 'null') return null;
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) return parsed;
  }
  return trimmed;
}

function parseConfigOptionFlag(raw: string): Readonly<{ id: string; value: SpawnConfigOptionValue }> {
  const separatorIndex = raw.indexOf('=');
  if (separatorIndex <= 0) {
    throw invalidCommandArguments('Invalid --config-option. Expected <id=value>.');
  }
  const id = raw.slice(0, separatorIndex).trim();
  if (!id) {
    throw invalidCommandArguments('Invalid --config-option. Expected <id=value>.');
  }
  return { id, value: parseConfigOptionValue(raw.slice(separatorIndex + 1)) };
}

function parseConfigOptions(argv: readonly string[]): Record<string, SpawnConfigOptionValue> | null {
  const configOptions: Record<string, SpawnConfigOptionValue> = {};
  for (const raw of readRepeatedFlagValues(argv, '--config-option')) {
    const parsed = parseConfigOptionFlag(raw);
    configOptions[parsed.id] = parsed.value;
  }

  const reasoningEffort = readFlagValue(argv, '--reasoning-effort');
  if (reasoningEffort) {
    configOptions.reasoning_effort = reasoningEffort.trim();
  }

  return Object.keys(configOptions).length > 0 ? configOptions : null;
}

function parseJsonFlagValue(raw: string, flag: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw invalidCommandArguments(`${flag} must be valid JSON`);
  }
}

function parseObjectJsonFlagValue(raw: string, flag: string): Record<string, unknown> {
  const parsed = parseJsonFlagValue(raw, flag);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw invalidCommandArguments(`${flag} must be a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

function readParsedJsonFlag<T>(
  argv: readonly string[],
  flag: string,
  parse: (value: unknown) => T,
): T | null {
  const raw = readFlagValue(argv, flag);
  if (!raw) return null;
  const parsed = parseJsonFlagValue(raw, flag);
  try {
    return parse(parsed);
  } catch {
    throw invalidCommandArguments(`Invalid ${flag}.`);
  }
}

function parseEnvironmentVariables(argv: readonly string[]): Record<string, string> | null {
  const values = readRepeatedFlagValues(argv, '--env');
  if (values.length === 0) return null;
  const environmentVariables: Record<string, string> = {};
  for (const raw of values) {
    const separatorIndex = raw.indexOf('=');
    if (separatorIndex <= 0) {
      throw invalidCommandArguments('Invalid --env. Expected <KEY=VALUE>.');
    }
    const key = raw.slice(0, separatorIndex).trim();
    if (!key) {
      throw invalidCommandArguments('Invalid --env. Expected <KEY=VALUE>.');
    }
    environmentVariables[key] = raw.slice(separatorIndex + 1);
  }
  return environmentVariables;
}

function parseTranscriptStorage(raw: string): 'persisted' | 'direct' {
  if (raw === 'persisted' || raw === 'direct') return raw;
  throw invalidCommandArguments('Invalid --transcript-storage.');
}

function rejectRetiredSessionCreateFlags(argv: readonly string[]): void {
  for (const raw of argv) {
    if (raw === '--') return;
    if (raw === '--host' || raw.startsWith('--host=')) {
      throw invalidCommandArguments(
        'Invalid session create argument: --host is no longer accepted; select the configured root server and use --machine-id.',
      );
    }
    if (raw === '--tag' || raw.startsWith('--tag=')) {
      throw invalidCommandArguments(
        'Invalid session create argument: --tag is no longer accepted; use --title and the returned Session id instead.',
      );
    }
    if (
      raw === '--runtime-descriptor-json'
      || raw.startsWith('--runtime-descriptor-json=')
      || raw === '--agent-runtime-descriptor-json'
      || raw.startsWith('--agent-runtime-descriptor-json=')
    ) {
      throw invalidCommandArguments(
        'Invalid session create argument: runtime descriptors are no longer accepted; use --agent, --model, and --mode.',
      );
    }
  }
}

export function parseSessionCreateSpawnOptions(argv: readonly string[]): ParsedSessionCreateSpawnOptions {
  rejectRetiredSessionCreateFlags(argv);
  assertSessionCommandArguments(argv, {
    usage: 'Usage: happier session create [options]',
    startIndex: 1,
    booleanFlags: ['--json', '--wait', '--follow', '--jsonl', '--resume-spawn-attempt'],
    valueFlags: [
      '--path', '--title', '--message', '--prompt', '--backend', '--agent', '--model',
      '--provider-connection', '--permission-mode', '--mode', '--launch-profile', '--profile',
      '--project-context-json', '--approval-profile',
      '--machine-id', '--server-id', '--spawn-attempt-id', '--transcript-storage', '--timeout',
      '--config-option', '--reasoning-effort', '--config-overrides-json', '--env', '--auth',
      '--connected-services', '--auth-json', '--connected-services-json', '--mcp-selection-json',
      '--terminal-json',
      '--skill', '--no-skill', '--mcp', '--no-mcp', '--startup-instructions-json', '--agent-args-json',
    ],
    maxPositionals: 1,
    inlineValueFlags: [
      '--path', '--title', '--message', '--prompt', '--backend', '--agent', '--model',
      '--provider-connection', '--permission-mode', '--mode', '--launch-profile', '--profile',
      '--project-context-json', '--approval-profile',
      '--machine-id', '--server-id', '--spawn-attempt-id', '--transcript-storage', '--timeout',
      '--reasoning-effort', '--config-overrides-json', '--auth', '--connected-services', '--auth-json',
      '--connected-services-json', '--mcp-selection-json', '--terminal-json',
      '--startup-instructions-json', '--agent-args-json',
    ],
  });
  if (readFlagValue(argv, '--timeout') !== null && !hasFlag(argv, '--wait')) {
    throw Object.assign(new Error('--timeout requires --wait.'), { code: 'invalid_arguments' });
  }
  const [positionalInitialPrompt = ''] = readCommandPositionals(argv, {
    startIndex: 1,
    valueFlags: [
      '--path', '--title', '--message', '--prompt', '--backend', '--agent', '--model',
      '--provider-connection', '--permission-mode', '--mode', '--launch-profile', '--profile',
      '--project-context-json', '--approval-profile',
      '--machine-id', '--server-id', '--spawn-attempt-id', '--transcript-storage',
      '--timeout',
      '--config-option', '--reasoning-effort', '--config-overrides-json', '--env', '--auth',
      '--connected-services', '--auth-json', '--connected-services-json', '--mcp-selection-json',
      '--terminal-json',
      '--skill', '--no-skill', '--mcp', '--no-mcp', '--startup-instructions-json', '--agent-args-json',
    ],
  });
  const { backendRaw, backendTargetKey, machineId, requestedDirectory } = readSessionTargetFlags(argv);
  const path = resolveRequestedSessionDirectoryIntent({ requestedDirectory });
  const title = (readFlagValue(argv, '--title') ?? '').trim();
  const flagInitialPrompt = (readFlagValue(argv, '--message') ?? readFlagValue(argv, '--prompt') ?? '').trim();
  if (flagInitialPrompt && positionalInitialPrompt) {
    throw invalidCommandArguments('Choose only one of a positional prompt, --message, or --prompt.');
  }
  const initialPrompt = flagInitialPrompt || positionalInitialPrompt;
  const agentSessionStartupInstructionsV1 = readParsedJsonFlag(argv, '--startup-instructions-json',
    value => SessionSpawnNewInputV2BaseSchema.shape.agentSessionStartupInstructionsV1.parse(value));
  const agentArgs = readParsedJsonFlag(argv, '--agent-args-json',
    value => SessionSpawnNewInputV2BaseSchema.shape.agentArgs.parse(value));
  const modelId = readRawFlagValue(argv, '--model');
  const providerConnectionId = readProviderConnectionFlag(argv);
  if (providerConnectionId !== undefined && !modelId?.trim()) {
    throw invalidCommandArguments('--provider-connection requires --model.');
  }
  const permissionMode = (readFlagValue(argv, '--permission-mode') ?? '').trim();
  const agentModeId = (readFlagValue(argv, '--mode') ?? '').trim();
  const launchProfileId = readFlagValue(argv, '--launch-profile');
  const legacyProfileId = readFlagValue(argv, '--profile');
  if (launchProfileId !== null && legacyProfileId !== null) {
    throw invalidCommandArguments('Choose only one of --launch-profile or --profile.');
  }
  const profileId = (launchProfileId ?? legacyProfileId ?? '').trim();
  const projectContext = readParsedJsonFlag(argv, '--project-context-json',
    value => SessionSpawnNewInputV2BaseSchema.shape.projectContext.parse(value));
  const approvalProfileRaw = readFlagValue(argv, '--approval-profile');
  const approvalProfile = SessionSpawnNewInputV2BaseSchema.shape.approvalProfileId.safeParse(
    approvalProfileRaw === 'null' ? null : approvalProfileRaw ?? undefined,
  );
  if (!approvalProfile.success) throw invalidCommandArguments('Invalid --approval-profile.');
  const serverId = (readFlagValue(argv, '--server-id') ?? '').trim();
  // Request identities reuse the Protocol-owned opaque identifier schema at
  // this sole validation point: 1-128 code units, Unicode allowed, no local
  // trim or character whitelist beyond the shared argv boundary.
  const spawnAttemptId = readRawFlagValue(argv, '--spawn-attempt-id');
  if (spawnAttemptId !== null && !ExternalActionRequestIdV1Schema.safeParse(spawnAttemptId).success) {
    throw invalidCommandArguments('Invalid --spawn-attempt-id.');
  }
  const resumeSpawnAttempt = hasFlag(argv, '--resume-spawn-attempt');
  if (resumeSpawnAttempt && !spawnAttemptId) {
    throw invalidCommandArguments('Invalid --resume-spawn-attempt without --spawn-attempt-id.');
  }
  const transcriptStorageRaw = (readFlagValue(argv, '--transcript-storage') ?? '').trim();
  const configOptions = parseConfigOptions(argv);
  const sessionConfigOptionOverrides = readParsedJsonFlag(
    argv,
    '--config-overrides-json',
    (value) => AcpConfigOptionOverridesV1Schema.parse(value),
  );
  const environmentVariables = parseEnvironmentVariables(argv);
  const authRaw = readFlagValue(argv, '--auth');
  const connectedServicesAliasRaw = readFlagValue(argv, '--connected-services');
  const authJsonRaw = readFlagValue(argv, '--auth-json');
  const connectedServicesJsonRaw = readFlagValue(argv, '--connected-services-json');
  if ((authRaw && connectedServicesAliasRaw) || (authJsonRaw && connectedServicesJsonRaw)) {
    throw invalidCommandArguments('Choose only one connected-services auth option.');
  }
  const connectedServicesAuthRaw = authRaw ?? connectedServicesAliasRaw;
  const connectedServicesRaw = authJsonRaw ?? connectedServicesJsonRaw;
  if (connectedServicesAuthRaw && connectedServicesRaw) {
    throw invalidCommandArguments('Choose only one connected-services auth option.');
  }
  const connectedServices = connectedServicesRaw ? (() => {
    const flag = authJsonRaw ? '--auth-json' : '--connected-services-json';
    const parsed = parseJsonFlagValue(connectedServicesRaw, flag);
    try {
      return ConnectedServiceBindingsV2IngressSchema.parse(parsed);
    } catch {
      throw invalidCommandArguments(`Invalid ${flag}.`);
    }
  })() : null;
  const connectedServicesAuthIntent = connectedServicesAuthRaw
    ? parseConnectedServicesLaunchAuth(connectedServicesAuthRaw)
    : undefined;
  const capabilitySelection = readParsedJsonFlag(
    argv,
    '--mcp-selection-json',
    (value) => ({ mcp: SessionMcpSelectionAuthoringV1Schema.parse(value) }),
  );
  const capabilitySelectionNames = {
    skills: { include: readRepeatedFlagValues(argv, '--skill'), exclude: readRepeatedFlagValues(argv, '--no-skill') },
    mcp: { include: readRepeatedFlagValues(argv, '--mcp'), exclude: readRepeatedFlagValues(argv, '--no-mcp') },
  };
  const hasCapabilityNames = Object.values(capabilitySelectionNames).some(kind => kind.include.length > 0 || kind.exclude.length > 0);
  const terminalRaw = readFlagValue(argv, '--terminal-json');
  const terminal = terminalRaw ? parseObjectJsonFlagValue(terminalRaw, '--terminal-json') : null;
  const transcriptStorage = transcriptStorageRaw ? parseTranscriptStorage(transcriptStorageRaw) : null;

  return {
    json: hasFlag(argv, '--json'),
    backendRaw,
    backendTargetKey,
    spawnAttemptId,
    resumeSpawnAttempt,
    spawnRequest: {
      directory: path,
      backendTargetKey,
      ...(title ? { title } : {}),
      ...(initialPrompt ? { initialInput: { text: initialPrompt } } : {}),
      ...(agentSessionStartupInstructionsV1 ? { agentSessionStartupInstructionsV1 } : {}),
      ...(agentArgs !== null && agentArgs !== undefined ? { agentArgs } : {}),
      ...(modelId ? { modelId } : {}),
      ...(providerConnectionId !== undefined ? { providerConnectionId } : {}),
      ...(permissionMode ? { permissionMode } : {}),
      ...(agentModeId ? { agentModeId } : {}),
      ...(sessionConfigOptionOverrides ? { sessionConfigOptionOverrides } : {}),
      ...(configOptions ? { configOptions } : {}),
      ...(profileId ? { profileId } : {}),
      ...(projectContext ? { projectContext } : {}),
      ...(approvalProfile.data !== undefined ? { approvalProfileId: approvalProfile.data } : {}),
      ...(environmentVariables ? { environmentVariables } : {}),
      ...(connectedServices ? { connectedServices } : {}),
      ...(capabilitySelection ? { capabilitySelection } : {}),
      ...(hasCapabilityNames ? { capabilitySelectionNames } : {}),
      ...(transcriptStorage ? { transcriptStorage } : {}),
      ...(terminal ? { terminal } : {}),
      ...(machineId ? { machineId } : {}),
      ...(serverId ? { serverId } : {}),
      ...(connectedServicesAuthIntent ? { connectedServicesAuthIntent } : {}),
    },
  };
}
