import { SessionApprovalProfilePolicyV1Schema } from '@happier-dev/protocol/actions/approvalProfileActionRowV1';
import { lazyZodSchema } from '@happier-dev/protocol/lazyZodSchema';
import { randomBytes as nodeRandomBytes } from 'node:crypto';
import {
  type SpawnSessionOptions,
} from '@/session/shared/spawnSessionContract';
import {
  readCanonicalSpawnRuntimeSelectionFromCompatIngress,
  readSpawnRuntimeDescriptorV1,
} from '@/rpc/handlers/spawnRuntimeSelection';
import { TERMINAL_MODES, type TerminalSpawnOptions } from '@/terminal/runtime/terminalConfig';
import { BackendTargetRefSchema } from '@happier-dev/protocol/backends/targets/backendTargetRef';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { BackendTargetRefV2Schema, readBackendTargetRefV2, writePersistedBackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { AgentExecutionTargetV1Schema } from '@happier-dev/protocol/agents/executionTargetV1';
import { ConnectedServiceMaterializationIdentityV1Schema } from '@happier-dev/protocol/sessions/metadata/connectedServiceMaterializationIdentityV1';
import { PluginContributionIdentityV1Schema } from '@happier-dev/protocol/plugins/contribution-identity';
import {
  openAccountScopedBlobCiphertext, openAccountScopedBlobCiphertextWithHistory, sealAccountScopedBlobCiphertext,
  type AccountScopedContentCryptoMaterial, type AdmittedAccountWritePolicy,
} from '@happier-dev/protocol/crypto/accountScopedCipher';
import { RuntimeDescriptorV1Schema, writeRuntimeDescriptorV1ForPersistence } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor';
import { readCapabilitySelectionCarrierV1, SessionCapabilitySelectionV1Schema } from '@happier-dev/protocol/reach/sessionCapabilitySelectionV1';
import { SessionCreationTagV1Schema } from '@happier-dev/protocol/sessions/creation/sessionCreationIdentityV1';
import { SessionManagedTargetPlacementV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { SessionModelSelectionV1Schema } from '@happier-dev/protocol/providers/model-selection';
import { isSessionModelRefSourceBound, SessionModelSelectionSchema, readSessionModelSelectionProviderConnectionId } from '@happier-dev/protocol/providers/selection/v2';
import { SessionTeamCredentialBindingIntentV1Schema } from '@happier-dev/protocol/teams/credentials/sessionBindingIntentV1';
import { SessionProviderBindingMetadataV1Schema } from '@happier-dev/protocol/providers/sessions/bindingMetadataV1';
import type { BackendTargetRefV1, BackendTargetRefV2, BackendTargetRefV2Input, AgentExecutionTargetV1 } from '@happier-dev/protocol';
import { readNonBlankOpaqueIdentifier } from '@happier-dev/protocol/strings/opaqueIdentifier';
import { readWorkspacePathSpellingV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import * as z from 'zod/mini';
import {
  resolveConcreteBackendTargetRefV2,
  resolveConcreteCompatBackendTargetRefs,
  type ResolvedConcreteBackendTargetRefs,
} from '@/session/backendTargets/resolveConcreteBackendTargetRefs';
import { HAPPIER_SESSION_CONNECTED_SERVICE_MATERIALIZATION_IDENTITY_ENV_KEY } from '@/agent/runtime/sessionConnectedServiceMaterializationIdentityEnv';
import type { StoredCredentials } from '@/persistence';
import { resolveCliAccountScopedCryptoMaterial } from '@/auth/accountScopedCryptoMaterial';
import { logger } from '@/ui/logger';
import { serializeAxiosErrorForLog } from '@/api/client/serializeAxiosErrorForLog';
import type { DeviceLocalSecretStorage } from '../deviceLocalSecretStorage';

const SAFE_RESPAWN_ENVIRONMENT_VARIABLE_KEYS = [
  'CLAUDE_CONFIG_DIR',
  'CODEX_HOME',
  'CODEX_SQLITE_HOME',
  HAPPIER_SESSION_CONNECTED_SERVICE_MATERIALIZATION_IDENTITY_ENV_KEY,
] as const;
const MAX_SEALED_RESPAWN_ENVIRONMENT_CIPHERTEXT_CHARS = 65_536;

type RespawnAccountContent = Readonly<{
  material: AccountScopedContentCryptoMaterial;
  writePolicy: AdmittedAccountWritePolicy;
}>;

const SealedRespawnEnvironmentVariablesSchema = lazyZodSchema(() => z.discriminatedUnion('format', [
  z.strictObject({
    format: z.literal('account_scoped_v1'),
    ciphertext: z.string().check(z.minLength(1), z.maxLength(MAX_SEALED_RESPAWN_ENVIRONMENT_CIPHERTEXT_CHARS)),
  }),
  z.strictObject({
    format: z.literal('device_local_v1'),
    ciphertext: z.string().check(z.minLength(1)),
  }),
]));

const TerminalTmuxSpawnOptionsSchema: z.ZodMiniType<NonNullable<TerminalSpawnOptions['tmux']>> = lazyZodSchema(() => z.looseObject({
    sessionName: z.optional(z.string()),
    isolated: z.optional(z.boolean()),
    tmpDir: z.optional(z.union([z.string(), z.null()])),
  }));

const TerminalSpawnOptionsSchema: z.ZodMiniType<TerminalSpawnOptions> = lazyZodSchema(() => z.looseObject({
    mode: z.optional(z.enum(TERMINAL_MODES)),
    tmux: z.optional(TerminalTmuxSpawnOptionsSchema),
    herdr: z.optional(z.object({ sessionName: z.optional(z.string()) })),
  }));

function pickPersistedEnvironmentVariables(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }

  const persisted = Object.fromEntries(
    Object.entries(value as Record<string, unknown>).flatMap(([key, raw]) => {
      if (typeof key !== 'string' || typeof raw !== 'string') return [];
      const trimmed = raw.trim();
      return trimmed ? [[key, trimmed]] : [];
    }),
  );

  return Object.keys(persisted).length > 0 ? persisted : undefined;
}

function pickSafeRespawnEnvironmentVariables(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }

  const record = value as Record<string, unknown>;
  const persisted = Object.fromEntries(
    SAFE_RESPAWN_ENVIRONMENT_VARIABLE_KEYS.flatMap((key) => {
      const raw = record[key];
      if (typeof raw !== 'string') return [];
      const trimmed = raw.trim();
      return trimmed ? [[key, trimmed]] : [];
    }),
  );

  return Object.keys(persisted).length > 0 ? persisted : undefined;
}

export function buildTrackedSessionRespawnEnvironmentVariables(params: Readonly<{
  expandedEnvironmentVariables: unknown;
  extraEnvForChild: unknown;
  excludedEnvironmentVariableKeys?: readonly string[];
}>): Record<string, string> | undefined {
  const expandedEnvironmentVariables = pickPersistedEnvironmentVariables(params.expandedEnvironmentVariables) ?? {};
  const safeExtraEnvForChild = pickSafeRespawnEnvironmentVariables(params.extraEnvForChild) ?? {};
  const merged = {
    ...expandedEnvironmentVariables,
    ...safeExtraEnvForChild,
  };
  const excluded = new Set(
    (params.excludedEnvironmentVariableKeys ?? []).map((key) => key.toLowerCase()),
  );
  for (const key of Object.keys(merged)) {
    if (excluded.has(key.toLowerCase())) {
      delete merged[key];
    }
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function sealRespawnEnvironmentVariables(params: Readonly<{
  environmentVariables: Record<string, string> | undefined;
  deviceLocalSecretStorage?: DeviceLocalSecretStorage;
  accountContent?: RespawnAccountContent;
  randomBytes?: (length: number) => Uint8Array;
}>): z.infer<typeof SealedRespawnEnvironmentVariablesSchema> | undefined {
  if (!params.environmentVariables) return undefined;
  if (params.deviceLocalSecretStorage) {
    return {
      format: 'device_local_v1',
      ciphertext: params.deviceLocalSecretStorage.sealJson({
        purpose: 'session_respawn_environment',
        value: params.environmentVariables,
        randomBytes: params.randomBytes,
      }),
    };
  }
  if (!params.accountContent) return undefined;
  return {
    format: 'account_scoped_v1',
    ciphertext: sealAccountScopedBlobCiphertext({
      writePolicy: params.accountContent.writePolicy,
      kind: 'session_respawn_environment',
      material: params.accountContent.material,
      payload: params.environmentVariables,
      randomBytes: params.randomBytes ?? nodeRandomBytes,
    }),
  };
}

function openRespawnEnvironmentVariables(params: Readonly<{
  sealedEnvironmentVariables: z.infer<typeof SealedRespawnEnvironmentVariablesSchema>;
  deviceLocalSecretStorage?: DeviceLocalSecretStorage;
  encryptionMaterial?: AccountScopedContentCryptoMaterial;
}>): Record<string, string> | null {
  if (params.sealedEnvironmentVariables.format === 'device_local_v1') {
    if (!params.deviceLocalSecretStorage) return null;
    const opened = params.deviceLocalSecretStorage.openJson({
      purpose: 'session_respawn_environment',
      ciphertext: params.sealedEnvironmentVariables.ciphertext,
    });
    const parsed = z.record(z.string(), z.string()).safeParse(opened);
    return parsed.success ? parsed.data : null;
  }
  if (!params.encryptionMaterial) return null;

  const opened = openAccountScopedBlobCiphertext({
    kind: 'session_respawn_environment',
    material: params.encryptionMaterial,
    ciphertext: params.sealedEnvironmentVariables.ciphertext,
  });
  if (!opened) return null;

  const parsed = z.record(z.string(), z.string()).safeParse(opened.value);
  return parsed.success ? parsed.data : null;
}

/** Device-local markers work independently of Account transport and remain usable after re-pairing. */
export async function resolveSessionRunnerRespawnAccountContent(
  spawnOptions: SpawnSessionOptions,
  credentials: StoredCredentials | null | undefined,
  deviceLocalSecretStorage: DeviceLocalSecretStorage | undefined,
): Promise<RespawnAccountContent | undefined> {
  if (deviceLocalSecretStorage || !credentials?.encryption || !pickPersistedEnvironmentVariables(spawnOptions.environmentVariables)) return undefined;
  try {
    const { resolveCliAccountContentStorageContext } = await import('@/api/client/accountKvJsonTransport');
    const storage = await resolveCliAccountContentStorageContext({ credentials });
    if (storage.mode === 'e2ee') return { material: storage.material, writePolicy: storage.admittedWritePolicy };
  } catch (error) {
    logger.warn('Account custody could not seal the Session respawn environment', { error: serializeAxiosErrorForLog(error) });
  }
  return undefined;
}

function areBackendTargetRefV1Equal(left: BackendTargetRefV1, right: BackendTargetRefV1): boolean {
  if (left.kind === 'builtInAgent') {
    return right.kind === 'builtInAgent' && left.agentId === right.agentId;
  }
  return right.kind === 'configuredAcpBackend' && left.backendId === right.backendId;
}

/**
 * Supported V1 readers validate the legacy target field but preserve unknown fields. Keep a
 * canonical V2 shadow only when the V1 projection would lose target identity. Remove this adapter
 * after released/predecessor V1 respawn takeover and rollback support has closed.
 */
function resolveNativeV1BackendTargetV2Shadow(
  refs: ResolvedConcreteBackendTargetRefs,
): BackendTargetRefV2 | undefined {
  const legacyRoundTrip = resolveConcreteCompatBackendTargetRefs(refs.backendTarget);
  if (!legacyRoundTrip
    || buildBackendTargetKeyV2(legacyRoundTrip.backendTargetV2) !== buildBackendTargetKeyV2(refs.backendTargetV2)) {
    return refs.backendTargetV2;
  }
  return undefined;
}

function canonicalizeSessionRunnerRespawnDescriptorIngress(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }

  const candidate = value as Record<string, unknown>;
  const capabilitySelection = readCapabilitySelectionCarrierV1(candidate);
  if ((candidate.capabilitySelection !== undefined || candidate.mcpSelection !== undefined) && !capabilitySelection) return undefined;
  const parsedAgentTarget = AgentExecutionTargetV1Schema.safeParse(candidate.agentTarget);
  const parsedAgentIdentity = PluginContributionIdentityV1Schema.safeParse(candidate.agentIdentity);
  // Earlier draft persistence wrote the qualified identity without its
  // `kind: agent` envelope. Import that exact shape without resolving it to a
  // host routing id; only the live registry owns that projection.
  const legacyAgentIdentityTarget: AgentExecutionTargetV1 | null = parsedAgentIdentity.success
    ? { kind: 'agent', identity: parsedAgentIdentity.data }
    : null;
  if (candidate.agentIdentity !== undefined && !legacyAgentIdentityTarget) {
    return undefined;
  }
  if (
    parsedAgentTarget.success
    && legacyAgentIdentityTarget
    && buildBackendTargetKeyV2(parsedAgentTarget.data) !== buildBackendTargetKeyV2(legacyAgentIdentityTarget)
  ) return undefined;
  const agentTarget = parsedAgentTarget.success ? parsedAgentTarget.data : legacyAgentIdentityTarget;
  const legacyBackendTargetRefs = resolveConcreteCompatBackendTargetRefs(
    candidate.backendTarget as never,
  );
  const normalizedBackendTargetRefs = legacyBackendTargetRefs;
  const normalizedBackendTargetV2Shadow = resolveConcreteBackendTargetRefV2(
    candidate.backendTargetV2 as never,
  );
  const normalizedBackendTargetV2 = candidate.version === 1 && normalizedBackendTargetV2Shadow
    ? normalizedBackendTargetV2Shadow
    : normalizedBackendTargetRefs?.backendTargetV2 ?? null;
  const persistedBackendTarget = candidate.version === 1
    ? normalizedBackendTargetRefs?.backendTarget
    : normalizedBackendTargetV2;
  // Released `cli-v0.2.1` persisted respawn ingress. Collapse its Codex flags
  // and descriptor alias into runtimeDescriptorV1. Remove after stored V1
  // takeover/rollback from those releases is no longer supported.
  const runtimeSelection = (() => {
    try {
      return readCanonicalSpawnRuntimeSelectionFromCompatIngress({
        agentId: normalizedBackendTargetV2?.sourceKind === 'built_in'
          ? normalizedBackendTargetV2.backendId
          : undefined,
        codexBackendMode: candidate.codexBackendMode
          ?? (candidate.experimentalCodexResume === true ? 'acp' : undefined),
        experimentalCodexAcp: candidate.experimentalCodexAcp,
        runtimeDescriptorV1: candidate.runtimeDescriptorV1,
        legacyAgentRuntimeDescriptorV1: candidate.agentRuntimeDescriptorV1,
      });
    } catch {
      return null;
    }
  })();
  if (!runtimeSelection) return undefined;
  const { runtimeDescriptorV1 } = runtimeSelection;
  const safeEnvironmentVariables = pickSafeRespawnEnvironmentVariables(candidate.environmentVariables);
  const hasCanonicalModelSelection = candidate.modelSelection !== undefined;
  const parsedSelection = SessionModelSelectionSchema.safeParse(candidate.modelSelection);
  const normalizedParsedSelection = parsedSelection.success
    ? (() => {
        try {
          const selectionTarget = readBackendTargetRefV2(
            parsedSelection.data.ref.agentTargetKey as BackendTargetRefV2Input,
          );
          return SessionModelSelectionSchema.parse({
            ...parsedSelection.data,
            ref: {
              ...parsedSelection.data.ref,
              agentTargetKey: buildBackendTargetKeyV2(selectionTarget),
            },
          });
        } catch {
          return parsedSelection.data;
        }
      })()
    : null;
  const legacyModelId = normalizeOptionalString(candidate.modelId);
  const modelSelection = normalizedParsedSelection
    ? normalizedParsedSelection
    : !hasCanonicalModelSelection && legacyModelId && (agentTarget || normalizedBackendTargetV2)
      ? SessionModelSelectionV1Schema.parse({
        v: 1,
        updatedAt: typeof candidate.modelUpdatedAt === 'number' && Number.isFinite(candidate.modelUpdatedAt)
          ? candidate.modelUpdatedAt
          : 0,
        ref: {
          agentTargetKey: buildBackendTargetKeyV2(agentTarget ?? normalizedBackendTargetV2!),
          providerConnectionId: null,
          modelId: legacyModelId,
        },
      })
      : undefined;
  const {
    experimentalCodexAcp: _legacyExperimentalCodexAcp,
    experimentalCodexResume: _legacyExperimentalCodexResume,
    agentRuntimeDescriptorV1: _legacyAgentRuntimeDescriptorV1,
    codexBackendMode: _legacyCodexBackendMode,
    agentIdentity: _persistedAgentIdentity,
    mcpSelection: _legacyMcpSelection,
    capabilitySelection: _capabilitySelection,
    ...rest
  } = candidate;

  return {
    ...rest,
    ...(capabilitySelection ? { capabilitySelection } : {}),
    ...(agentTarget ? { agentTarget } : {}),
    ...(persistedBackendTarget ? { backendTarget: persistedBackendTarget } : {}),
    ...(normalizedBackendTargetV2Shadow ? { backendTargetV2: normalizedBackendTargetV2Shadow } : {}),
    ...(runtimeDescriptorV1 ? { runtimeDescriptorV1 } : {}),
    ...(safeEnvironmentVariables ? { environmentVariables: safeEnvironmentVariables } : {}),
    ...(modelSelection ? { modelSelection } : {}),
  };
}

export const SessionRunnerRespawnDescriptorSchema = lazyZodSchema(() => (<I extends z.core.$ZodType, O extends z.core.$ZodType>(input: I, output: O) => new z.ZodMiniPipe({ type: 'pipe', in: input, out: output }) as z.ZodMiniPipe<I, O>)(z.transform(canonicalizeSessionRunnerRespawnDescriptorIngress), z.looseObject({
    version: z.union([z.literal(1), z.literal(2)]),
    directory: z.string(),
    directoryKind: z.optional(z.enum(['path', 'managed'])),
    /** Kept only when the start refused it: a restart may then not create a missing folder either. */
    approvedNewDirectoryCreation: z.optional(z.boolean()),
    sessionCreationTag: z.optional(SessionCreationTagV1Schema),
    agentTarget: z.optional(AgentExecutionTargetV1Schema),
    backendTarget: z.optional(z.union([BackendTargetRefSchema, BackendTargetRefV2Schema])),
    backendTargetV2: z.optional(BackendTargetRefV2Schema),
    resume: z.optional(z.string()),
    vendorResumeId: z.optional(z.string()),
    existingSessionId: z.optional(z.string()),
    spawnNonce: z.optional(z.string()),
    transcriptStorage: z.optional(z.enum(['persisted', 'direct'])),
    terminal: z.optional(TerminalSpawnOptionsSchema),
    windowsRemoteSessionLaunchMode: z.optional(z.enum(['hidden', 'windows_terminal', 'console'])),
    windowsRemoteSessionConsole: z.optional(z.enum(['hidden', 'visible'])),
    windowsTerminalWindowName: z.optional(z.string()),
    profileId: z.optional(z.string()),
    permissionMode: z.optional(z.string()),
    approvalProfile: z.optional(z.nullable(SessionApprovalProfilePolicyV1Schema)),
    permissionModeUpdatedAt: z.optional(z.number().check(z.int())),
    agentModeId: z.optional(z.string()),
    agentModeUpdatedAt: z.optional(z.number().check(z.int())),
    modelSelection: z.optional(SessionModelSelectionSchema),
    // Only while a shared Team account of the chosen pool or gateway pays: the choice itself doesn't name it.
    teamCredentialBindings: z.optional(z.array(SessionTeamCredentialBindingIntentV1Schema)),
    modelId: z.optional(z.string()),
    modelUpdatedAt: z.optional(z.number().check(z.int())),
    providerBindingMetadataV1: z.optional(SessionProviderBindingMetadataV1Schema),
    sessionConfigOptionOverrides: z.optional(z.unknown()),
    nativeSandbox: z.optional(z.enum(['on', 'off'])),
    environmentVariables: z.optional(z.record(z.string(), z.string())),
    sealedEnvironmentVariables: z.optional(SealedRespawnEnvironmentVariablesSchema),
    connectedServices: z.optional(z.unknown()),
    connectedServiceMaterializationIdentityV1: z.optional(ConnectedServiceMaterializationIdentityV1Schema),
    capabilitySelection: z.optional(SessionCapabilitySelectionV1Schema),
    runtimeDescriptorV1: z.optional(RuntimeDescriptorV1Schema),
    // A placed Session (its Agents run in a managed target): a daemon that reattaches its runner, or
    // respawns it, keeps it there and reaches its held Agent through that target.
    managedTargetPlacement: z.optional(SessionManagedTargetPlacementV1Schema),
  }).check(z.superRefine((value, ctx) => {
    const backendTargetRefs = value.backendTarget
      ? resolveConcreteCompatBackendTargetRefs(value.backendTarget)
      : null;
    const backendTargetV2ShadowRefs = value.backendTargetV2
      ? resolveConcreteCompatBackendTargetRefs(value.backendTargetV2)
      : null;
    if (value.backendTargetV2) {
      if (value.version !== 1) {
        ctx.addIssue({
          code: "custom",
          path: ['backendTargetV2'],
          message: 'Canonical backend target shadow is reserved for native descriptor V1 compatibility',
        });
      }
      if (!backendTargetRefs) {
        ctx.addIssue({
          code: "custom",
          path: ['backendTarget'],
          message: 'Canonical backend target shadow requires a legacy backend target carrier',
        });
      } else if (!backendTargetV2ShadowRefs
        || !areBackendTargetRefV1Equal(backendTargetRefs.backendTarget, backendTargetV2ShadowRefs.backendTarget)) {
        ctx.addIssue({
          code: "custom",
          path: ['backendTargetV2'],
          message: 'Canonical backend target shadow must project to the legacy backend target carrier',
        });
      }
    }
    const semanticBackendTargetRefs = value.version === 1 && backendTargetV2ShadowRefs
      ? backendTargetV2ShadowRefs
      : backendTargetRefs;
    const semanticTargetKey = value.agentTarget
      ? buildBackendTargetKeyV2(value.agentTarget)
      : semanticBackendTargetRefs
        ? buildBackendTargetKeyV2(semanticBackendTargetRefs.backendTargetV2)
        : null;
    if (value.modelSelection && value.modelSelection.ref.agentTargetKey !== semanticTargetKey) {
      ctx.addIssue({
        code: "custom",
        path: ['modelSelection', 'ref', 'agentTargetKey'],
        message: 'Model selection agent target must match the persisted Session target',
      });
    }
    const providerConnectionId = value.modelSelection ? readSessionModelSelectionProviderConnectionId(value.modelSelection) : null;
    const hasProviderContinuity = providerConnectionId !== null || value.providerBindingMetadataV1 !== undefined;
    if (value.version === 1 && hasProviderContinuity) {
      ctx.addIssue({
        code: "custom",
        path: ['version'],
        message: 'Provider-bound respawn continuity requires descriptor version 2',
      });
    }
    if (value.version === 2 && !hasProviderContinuity) {
      ctx.addIssue({
        code: "custom",
        path: ['version'],
        message: 'Respawn descriptor version 2 is reserved for Provider-bound continuity',
      });
    }
    if (value.providerBindingMetadataV1) {
      if (!providerConnectionId) {
        ctx.addIssue({
          code: "custom",
          path: ['providerBindingMetadataV1'],
          message: 'Provider binding continuity requires a Provider-bound model selection',
        });
      } else if (value.providerBindingMetadataV1.connectionId !== providerConnectionId) {
        ctx.addIssue({
          code: "custom",
          path: ['providerBindingMetadataV1', 'connectionId'],
          message: 'Provider binding continuity must match the selected Provider connection',
        });
      } else if (!value.providerBindingMetadataV1.model) {
        ctx.addIssue({
          code: "custom",
          path: ['providerBindingMetadataV1', 'model'],
          message: 'Provider binding continuity requires the retained active model',
        });
      } else if (
        value.providerBindingMetadataV1.model.id
          !== value.modelSelection?.ref.modelId
      ) {
        ctx.addIssue({
          code: "custom",
          path: ['providerBindingMetadataV1', 'model', 'id'],
          message: 'Provider binding model must match the selected active model',
        });
      }
    } else if (providerConnectionId) {
      ctx.addIssue({
        code: "custom",
        path: ['providerBindingMetadataV1'],
        message: 'Provider-bound model selection requires binding continuity metadata',
      });
    }
  }))));

export type SessionRunnerRespawnDescriptor = z.infer<typeof SessionRunnerRespawnDescriptorSchema>;

/**
 * Compatibility alias retained for existing internal imports while descriptor
 * V1 (native/predecessor) and V2 (Provider-bound) coexist at the same owner.
 */
export const SessionRunnerRespawnDescriptorV1Schema = SessionRunnerRespawnDescriptorSchema;
export type SessionRunnerRespawnDescriptorV1 = SessionRunnerRespawnDescriptor;

export function writeSessionRunnerRespawnDescriptorForPersistence(
  descriptor: SessionRunnerRespawnDescriptorV1,
): Readonly<Record<string, unknown>> {
  const parsed = SessionRunnerRespawnDescriptorV1Schema.parse(descriptor);
  const semanticBackendTarget = parsed.version === 1 && parsed.backendTargetV2
    ? parsed.backendTargetV2
    : parsed.backendTarget;
  const runtimeBackendTarget = semanticBackendTarget
    ? resolveConcreteCompatBackendTargetRefs(semanticBackendTarget)?.backendTargetV2 ?? null
    : null;
  const persistedBackendTarget = runtimeBackendTarget
    ? writePersistedBackendTargetRefV2(runtimeBackendTarget)
    : null;
  const persistedRuntimeDescriptor = parsed.runtimeDescriptorV1
    ? writeRuntimeDescriptorV1ForPersistence(parsed.runtimeDescriptorV1)
    : undefined;
  const persistedModelSelection = parsed.modelSelection && runtimeBackendTarget
    ? {
        ...parsed.modelSelection,
        ref: {
          ...parsed.modelSelection.ref,
          agentTargetKey: buildBackendTargetKeyV2(runtimeBackendTarget),
        },
      }
    : parsed.modelSelection;

  if (persistedBackendTarget?.kind !== 'agent') {
    return {
      ...parsed,
      ...(persistedRuntimeDescriptor ? { runtimeDescriptorV1: persistedRuntimeDescriptor } : {}),
      ...(persistedModelSelection ? { modelSelection: persistedModelSelection } : {}),
    };
  }

  const {
    backendTarget: _legacyBackendTarget,
    backendTargetV2: _legacyBackendTargetV2,
    runtimeDescriptorV1: _runtimeDescriptor,
    modelSelection: _modelSelection,
    ...rest
  } = parsed;
  return {
    ...rest,
    // A configured contribution's identity alone cannot identify its instance.
    ...(persistedBackendTarget.definitionId === undefined
      ? { agentIdentity: persistedBackendTarget.identity }
      : { agentTarget: persistedBackendTarget }),
    ...(persistedModelSelection ? { modelSelection: persistedModelSelection } : {}),
    ...(persistedRuntimeDescriptor ? { runtimeDescriptorV1: persistedRuntimeDescriptor } : {}),
  };
}

function normalizeOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** The same runner on another model: everything else it was started with stays as recorded. */
export function replaceSessionRunnerRespawnModelBinding(
  descriptor: SessionRunnerRespawnDescriptorV1,
  spawnOptions: SpawnSessionOptions,
): SessionRunnerRespawnDescriptorV1 | null {
  const selected = buildSessionRunnerRespawnDescriptorV1FromSpawnOptions({ ...spawnOptions, environmentVariables: undefined });
  if (!selected) return null;
  const { backendTarget, backendTargetV2, modelSelection, teamCredentialBindings, modelId, modelUpdatedAt, providerBindingMetadataV1 } = selected;
  return { ...descriptor, version: selected.version,
    backendTarget, backendTargetV2, modelSelection, teamCredentialBindings, modelId, modelUpdatedAt, providerBindingMetadataV1 };
}

export function buildSessionRunnerRespawnDescriptorV1FromSpawnOptions(
  spawnOptions: SpawnSessionOptions,
  options?: Readonly<{
    deviceLocalSecretStorage?: DeviceLocalSecretStorage;
    accountContent?: RespawnAccountContent;
    randomBytes?: (length: number) => Uint8Array;
    vendorResumeId?: string;
  }>,
): SessionRunnerRespawnDescriptorV1 | null {
  const directory = readWorkspacePathSpellingV1(spawnOptions.directory);
  if (!directory) return null;
  // Opaque Agent identity: recovery must respawn with the same bytes.
  const resume = readNonBlankOpaqueIdentifier(spawnOptions.resume) ?? undefined;
  const vendorResumeId = readNonBlankOpaqueIdentifier(options?.vendorResumeId) ?? undefined;
  const existingSessionId = normalizeOptionalString(spawnOptions.existingSessionId);
  const spawnNonce = normalizeOptionalString(spawnOptions.spawnNonce);
  const transcriptStorage = spawnOptions.transcriptStorage === 'direct' ? 'direct' : undefined;
  const canonicalBackendTarget = resolveConcreteBackendTargetRefV2(spawnOptions.backendTarget);
  const backendTargetRefs = canonicalBackendTarget
    ? resolveConcreteCompatBackendTargetRefs(canonicalBackendTarget)
    : null;
  const safeEnvironmentVariables = pickSafeRespawnEnvironmentVariables(spawnOptions.environmentVariables);
  const persistedEnvironmentVariables = pickPersistedEnvironmentVariables(spawnOptions.environmentVariables);
  const runtimeDescriptorV1 = readSpawnRuntimeDescriptorV1(spawnOptions);
  const chosenProviderConnectionId = spawnOptions.modelSelection ? readSessionModelSelectionProviderConnectionId(spawnOptions.modelSelection) : null;
  // Started on the shared account active in this gateway's pool: the gateway itself was not opened. The
  // Session keeps the choice, and a restart decides the account again from it.
  const chosenRef = spawnOptions.modelSelection?.ref;
  const paidBinding = spawnOptions.teamCredentialBindings?.find(binding => binding.slot.kind === 'provider_model');
  // Options restored from such a record hold no choice, only the binding that names the model.
  const sharedAccount = (chosenRef ? isSessionModelRefSourceBound(chosenRef) && !('source' in chosenRef && chosenRef.source === 'team_resource')
    : paidBinding?.resourceId && paidBinding.deliveryMode === 'brokered' && paidBinding.providerModelSelection) ? paidBinding : undefined;
  const startedOnSharedAccount = chosenProviderConnectionId !== null && !spawnOptions.providerBindingMetadataV1 && Boolean(sharedAccount?.resourceId);
  const modelSelection = startedOnSharedAccount ? undefined : spawnOptions.modelSelection;
  const selectedProviderConnectionId = startedOnSharedAccount ? null : chosenProviderConnectionId;
  const backendTarget = selectedProviderConnectionId
    ? backendTargetRefs?.backendTargetV2
    : backendTargetRefs?.backendTarget;
  const backendTargetV2Shadow = !selectedProviderConnectionId && backendTargetRefs
    ? resolveNativeV1BackendTargetV2Shadow(backendTargetRefs)
    : undefined;
  if ((spawnOptions.providerBindingMetadataV1 && !selectedProviderConnectionId)
    || (!spawnOptions.providerBindingMetadataV1 && selectedProviderConnectionId)
    || (spawnOptions.providerBindingMetadataV1
      && selectedProviderConnectionId
      && (
        spawnOptions.providerBindingMetadataV1.connectionId !== selectedProviderConnectionId
        || !spawnOptions.providerBindingMetadataV1.model
        || (
          spawnOptions.providerBindingMetadataV1.model.id
            !== modelSelection?.ref.modelId
        )
      ))) {
    return null;
  }
  const sealedEnvironmentVariables = sealRespawnEnvironmentVariables({
    environmentVariables: persistedEnvironmentVariables,
    deviceLocalSecretStorage: options?.deviceLocalSecretStorage,
    accountContent: options?.accountContent,
    randomBytes: options?.randomBytes,
  });

  const descriptor: SessionRunnerRespawnDescriptor = {
    version: selectedProviderConnectionId ? 2 : 1,
    directory,
    ...(spawnOptions.directoryKind ? { directoryKind: spawnOptions.directoryKind } : {}),
    ...(spawnOptions.approvedNewDirectoryCreation === false ? { approvedNewDirectoryCreation: false } : {}),
    ...(spawnOptions.sessionCreationTag ? { sessionCreationTag: spawnOptions.sessionCreationTag } : {}),
    ...(spawnOptions.agentTarget ? { agentTarget: spawnOptions.agentTarget } : {}),
    ...(backendTarget ? { backendTarget } : {}),
    ...(backendTargetV2Shadow ? { backendTargetV2: backendTargetV2Shadow } : {}),
    ...(resume ? { resume } : {}),
    ...(vendorResumeId ? { vendorResumeId } : {}),
    ...(existingSessionId ? { existingSessionId } : {}),
    ...(spawnNonce ? { spawnNonce } : {}),
    ...(transcriptStorage ? { transcriptStorage } : {}),
    ...(spawnOptions.terminal ? { terminal: spawnOptions.terminal } : {}),
    ...(spawnOptions.windowsRemoteSessionLaunchMode ? { windowsRemoteSessionLaunchMode: spawnOptions.windowsRemoteSessionLaunchMode } : {}),
    ...(spawnOptions.windowsRemoteSessionConsole ? { windowsRemoteSessionConsole: spawnOptions.windowsRemoteSessionConsole } : {}),
    ...(spawnOptions.windowsTerminalWindowName ? { windowsTerminalWindowName: spawnOptions.windowsTerminalWindowName } : {}),
    ...(typeof spawnOptions.profileId === 'string' ? { profileId: spawnOptions.profileId } : {}),
    ...(typeof spawnOptions.permissionMode === 'string' ? { permissionMode: spawnOptions.permissionMode } : {}),
    ...(spawnOptions.scopedSessionReopen?.followedApprovalProfile !== undefined
      ? { approvalProfile: spawnOptions.scopedSessionReopen.followedApprovalProfile } : {}),
    ...(typeof spawnOptions.permissionModeUpdatedAt === 'number' ? { permissionModeUpdatedAt: spawnOptions.permissionModeUpdatedAt } : {}),
    ...(typeof spawnOptions.agentModeId === 'string' ? { agentModeId: spawnOptions.agentModeId } : {}),
    ...(typeof spawnOptions.agentModeUpdatedAt === 'number' ? { agentModeUpdatedAt: spawnOptions.agentModeUpdatedAt } : {}),
    ...(modelSelection ? { modelSelection } : {}),
    // The gateway choice is left out above, so the binding names the model the surviving runner reopens with.
    ...(sharedAccount?.resourceId && !spawnOptions.providerBindingMetadataV1 ? { teamCredentialBindings: [startedOnSharedAccount && chosenRef
      ? { ...sharedAccount, providerModelSelection: sharedAccount.providerModelSelection ?? { agentTargetKey: chosenRef.agentTargetKey, modelId: chosenRef.modelId } }
      : sharedAccount] } : {}),
    ...(modelSelection && (modelSelection.v === 1
      ? modelSelection.ref.providerConnectionId === null : modelSelection.ref.source === 'native')
      ? {
          modelId: modelSelection.ref.modelId,
          modelUpdatedAt: modelSelection.updatedAt,
        }
      : {}),
    ...(spawnOptions.providerBindingMetadataV1
      && selectedProviderConnectionId
      ? { providerBindingMetadataV1: spawnOptions.providerBindingMetadataV1 }
      : {}),
    ...(spawnOptions.sessionConfigOptionOverrides ? { sessionConfigOptionOverrides: spawnOptions.sessionConfigOptionOverrides } : {}),
    ...(spawnOptions.nativeSandbox !== undefined ? { nativeSandbox: spawnOptions.nativeSandbox } : {}),
    ...(safeEnvironmentVariables ? { environmentVariables: safeEnvironmentVariables } : {}),
    ...(sealedEnvironmentVariables ? { sealedEnvironmentVariables } : {}),
    ...(spawnOptions.connectedServices ? { connectedServices: spawnOptions.connectedServices } : {}),
    ...(spawnOptions.connectedServiceMaterializationIdentityV1
      ? { connectedServiceMaterializationIdentityV1: spawnOptions.connectedServiceMaterializationIdentityV1 }
      : {}),
    ...(spawnOptions.capabilitySelection ? { capabilitySelection: spawnOptions.capabilitySelection } : {}),
    ...(runtimeDescriptorV1 ? { runtimeDescriptorV1 } : {}),
    ...(spawnOptions.managedTargetPlacement ? { managedTargetPlacement: spawnOptions.managedTargetPlacement } : {}),
  };

  const parsed = SessionRunnerRespawnDescriptorV1Schema.safeParse(descriptor);
  return parsed.success ? parsed.data : null;
}

/** A restart may bring back a missing folder of the person's, unless the start itself was not allowed to create one. */
export function mayRestartCreateDirectory(start: Pick<SpawnSessionOptions, 'directoryKind' | 'approvedNewDirectoryCreation'>): boolean {
  return start.directoryKind !== 'managed' && start.approvedNewDirectoryCreation !== false;
}

export function buildSpawnSessionOptionsFromRespawnDescriptorV1(
  descriptor: SessionRunnerRespawnDescriptorV1,
  options?: Readonly<{
    deviceLocalSecretStorage?: DeviceLocalSecretStorage;
    encryptionMaterial?: AccountScopedContentCryptoMaterial;
  }>,
): SpawnSessionOptions {
  const openedEnvironmentVariables = descriptor.sealedEnvironmentVariables
    ? openRespawnEnvironmentVariables({
        sealedEnvironmentVariables: descriptor.sealedEnvironmentVariables,
        deviceLocalSecretStorage: options?.deviceLocalSecretStorage,
        encryptionMaterial: options?.encryptionMaterial,
      })
    : null;
  return buildSpawnSessionOptions(descriptor, openedEnvironmentVariables);
}

/** Machine takeover tries its local custody before reading a selected marker with Account history. */
export async function restoreSpawnSessionOptionsFromRespawnDescriptor(
  descriptor: SessionRunnerRespawnDescriptorV1,
  options: Readonly<{
    credentials?: StoredCredentials | null;
    deviceLocalSecretStorage?: DeviceLocalSecretStorage;
  }>,
): Promise<SpawnSessionOptions> {
  const sealed = descriptor.sealedEnvironmentVariables;
  const { credentials } = options;
  if (sealed?.format !== 'account_scoped_v1' || !credentials?.encryption) {
    return buildSpawnSessionOptionsFromRespawnDescriptorV1(descriptor, options);
  }
  try {
    const opened = await openAccountScopedBlobCiphertextWithHistory({
      kind: 'session_respawn_environment', material: resolveCliAccountScopedCryptoMaterial(credentials), ciphertext: sealed.ciphertext,
      readPredecessorHistory: async () => {
        const { resolveCliAccountContentStorageContext } = await import('@/api/client/accountKvJsonTransport');
        const storage = await resolveCliAccountContentStorageContext({ credentials, usage: 'identity' });
        return storage.mode === 'e2ee' ? await storage.readPredecessorHistory?.() ?? null : null;
      },
    });
    const parsed = z.record(z.string(), z.string()).safeParse(opened?.value);
    return buildSpawnSessionOptions(descriptor, parsed.success ? parsed.data : null);
  } catch (error) {
    logger.warn('Account custody could not restore the Session respawn environment', { error: serializeAxiosErrorForLog(error) });
    return buildSpawnSessionOptions(descriptor, null);
  }
}

function buildSpawnSessionOptions(
  descriptor: SessionRunnerRespawnDescriptorV1,
  openedEnvironmentVariables: Record<string, string> | null,
): SpawnSessionOptions {
  const environmentVariables = openedEnvironmentVariables ?? descriptor.environmentVariables;
  const persistedBackendTarget = descriptor.version === 1 && descriptor.backendTargetV2
    ? descriptor.backendTargetV2
    : descriptor.backendTarget;
  const backendTarget = persistedBackendTarget
    ? resolveConcreteCompatBackendTargetRefs(persistedBackendTarget)?.backendTargetV2
    : null;

  return {
    directory: descriptor.directory,
    ...(descriptor.directoryKind ? { directoryKind: descriptor.directoryKind } : {}),
    ...(descriptor.sessionCreationTag ? { sessionCreationTag: descriptor.sessionCreationTag } : {}),
    ...(descriptor.agentTarget ? { agentTarget: descriptor.agentTarget } : {}),
    ...(backendTarget ? { backendTarget } : {}),
    ...(typeof descriptor.resume === 'string' ? { resume: descriptor.resume } : {}),
    ...(typeof descriptor.existingSessionId === 'string' ? { existingSessionId: descriptor.existingSessionId } : {}),
    ...(typeof descriptor.spawnNonce === 'string' ? { spawnNonce: descriptor.spawnNonce } : {}),
    ...(descriptor.transcriptStorage === 'direct' ? { transcriptStorage: 'direct' } : {}),
    ...(descriptor.terminal ? { terminal: descriptor.terminal } : {}),
    ...(descriptor.windowsRemoteSessionLaunchMode ? { windowsRemoteSessionLaunchMode: descriptor.windowsRemoteSessionLaunchMode } : {}),
    ...(descriptor.windowsRemoteSessionConsole ? { windowsRemoteSessionConsole: descriptor.windowsRemoteSessionConsole } : {}),
    ...(descriptor.windowsTerminalWindowName ? { windowsTerminalWindowName: descriptor.windowsTerminalWindowName } : {}),
    ...(typeof descriptor.profileId === 'string' ? { profileId: descriptor.profileId } : {}),
    ...(typeof descriptor.permissionMode === 'string' ? { permissionMode: descriptor.permissionMode as any } : {}),
    ...(typeof descriptor.permissionModeUpdatedAt === 'number' ? { permissionModeUpdatedAt: descriptor.permissionModeUpdatedAt } : {}),
    ...(typeof descriptor.agentModeId === 'string' ? { agentModeId: descriptor.agentModeId } : {}),
    ...(typeof descriptor.agentModeUpdatedAt === 'number' ? { agentModeUpdatedAt: descriptor.agentModeUpdatedAt } : {}),
    ...(descriptor.modelSelection ? { modelSelection: descriptor.modelSelection } : {}),
    ...(descriptor.teamCredentialBindings ? { teamCredentialBindings: descriptor.teamCredentialBindings } : {}),
    ...(descriptor.providerBindingMetadataV1
      ? { providerBindingMetadataV1: descriptor.providerBindingMetadataV1 }
      : {}),
    ...(descriptor.sessionConfigOptionOverrides ? { sessionConfigOptionOverrides: descriptor.sessionConfigOptionOverrides as any } : {}),
    ...(descriptor.nativeSandbox !== undefined ? { nativeSandbox: descriptor.nativeSandbox } : {}),
    ...(environmentVariables ? { environmentVariables } : {}),
    ...(descriptor.connectedServices ? { connectedServices: descriptor.connectedServices } : {}),
    ...(descriptor.connectedServiceMaterializationIdentityV1
      ? { connectedServiceMaterializationIdentityV1: descriptor.connectedServiceMaterializationIdentityV1 }
      : {}),
    ...(descriptor.capabilitySelection ? { capabilitySelection: descriptor.capabilitySelection } : {}),
    ...(descriptor.runtimeDescriptorV1 ? { runtimeDescriptorV1: descriptor.runtimeDescriptorV1 } : {}),
    ...(descriptor.managedTargetPlacement ? { managedTargetPlacement: descriptor.managedTargetPlacement } : {}),
    approvedNewDirectoryCreation: mayRestartCreateDirectory(descriptor),
  };
}
