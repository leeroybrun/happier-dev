import { realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { readPaddedBase64DecodedLength } from '@happier-dev/plugin-sdk/protocol';
import { SPAWN_SESSION_ERROR_CODES } from '@happier-dev/plugin-sdk/sessions';
import { isPluginError, type PluginInvocationContext } from '@happier-dev/plugin-sdk';
import { createSecureTempDirectorySync } from '@happier-dev/plugin-sdk/fs';
import {
  type AgentRuntimeHandoffSurface,
  type AgentTerminalSessionStateUpdate,
} from '@happier-dev/plugin-sdk/agents/runtime';

import { isNativeOpenCodeSessionId } from '../../../identity/session.js';
import {
  buildOpenCodeSessionEnvironmentVariables,
  readOpenCodeSessionAffinityFromMetadata,
  type OpenCodeSessionAffinity,
} from '../../../identity/affinity.js';
import { buildOpenCodeAgentRuntimeDescriptorV1 } from '../../../identity/runtimeDescriptor.js';
import { openCodeOneOffCommandArgs, type OpenCodeServerDialect } from '../../../runtime/server/dialect.js';
import { resolveOpenCodeManagedServerDialect } from '../../../runtime/server/managedServerDialect.js';
import { OPEN_CODE_SYSTEM_TOOL_ID } from '../../../systemTool.js';
import { describeOpenedOpenCodeTranscriptSource, type OpenCodeExternalSessionSource } from '../external/client.js';
import {
  extractOpenCodeSessionHandoffAgentBundleRecords,
  readOpenCodeSessionExport,
} from './exportRecords.js';
import { cleanUpAfterHandoff, readOpenCodeSessionFromServer } from './sessionExport.js';

type OpenCodeSessionBundle = Readonly<{
  agentId: 'opencode';
  remoteSessionId: string;
  exportJsonBase64: string;
  affinity: OpenCodeSessionAffinity;
}>;

function sessionStateUpdatesForImportedSession(params: Readonly<{
  providerSessionId: string;
  backendMode: 'server';
  serverBaseUrl?: string | null;
  serverBaseUrlExplicit?: boolean;
}>): AgentTerminalSessionStateUpdate[] {
  const runtimeDescriptor = buildOpenCodeAgentRuntimeDescriptorV1({
    backendMode: params.backendMode,
    providerSessionId: params.providerSessionId,
    ...(params.serverBaseUrl ? { serverBaseUrl: params.serverBaseUrl } : {}),
    ...(params.serverBaseUrl && params.serverBaseUrlExplicit ? { serverBaseUrlExplicit: true } : {}),
  });

  return [
    {
      fieldId: 'identity.runtimeDescriptor',
      value: runtimeDescriptor,
    },
    {
      fieldId: 'identity.providerSessionId',
      value: params.providerSessionId,
    },
  ];
}

const OWN_SERVER_REFUSAL = 'A conversation on a separate OpenCode server can only be moved from and to your own computer.';
/** The conversation stays on a server the person runs; nothing is copied and no version has to read it. */
const SERVER_BUNDLE_FORMAT = 'server';

/** Where this conversation lives: the server the person runs, or OpenCode's own data on this computer. */
function readSessionSource(directory: string, affinity: OpenCodeSessionAffinity | undefined, ownHome: boolean): OpenCodeExternalSessionSource {
  // An address in the Session's details can be anybody's server on this computer.
  if (ownHome && affinity?.serverBaseUrlExplicit) {
    throw new Error(OWN_SERVER_REFUSAL);
  }
  const source = describeOpenedOpenCodeTranscriptSource(
    directory,
    affinity?.serverBaseUrlExplicit && affinity.serverBaseUrl ? affinity.serverBaseUrl : undefined,
  );
  if (!source) throw new Error('The OpenCode server address of this conversation is not usable');
  return source;
}

function importedSessionResult(params: Readonly<{
  providerSessionId: string;
  targetDirectory: string;
  source: OpenCodeExternalSessionSource;
}>) {
  const session = {
    backendMode: 'server',
    ...(params.source.baseUrl ? { serverBaseUrl: params.source.baseUrl, serverBaseUrlExplicit: true } : {}),
  } as const;
  return {
    ok: true,
    value: {
      providerSessionId: params.providerSessionId,
      source: params.source,
      launch: {
        directory: params.targetDirectory,
        environmentVariables: buildOpenCodeSessionEnvironmentVariables(session),
        sessionStateUpdates: sessionStateUpdatesForImportedSession({ ...session, providerSessionId: params.providerSessionId }),
      },
    },
  } as const;
}

type OpenCodeCommandContext = Readonly<{
  context: PluginInvocationContext;
  dialect: OpenCodeServerDialect;
  /** Its folder comes with the environment of this call. */
  ownHome: boolean;
}>;

/** One command on the data that the started server reads, in the folder the conversation moves to. */
async function runOpenCodeSessionCommand(
  params: OpenCodeCommandContext,
  operation: 'import' | 'delete',
  operand: string,
): Promise<void> {
  const { exec } = params.context.services;
  const { executable } = await exec.systemTools.resolve({
    toolId: OPEN_CODE_SYSTEM_TOOL_ID,
    purpose: 'Import an OpenCode conversation from another computer',
  });
  const result = await exec.run({
    executable,
    args: [...(params.dialect === 'v2' ? ['session', operation] : [operation]), ...openCodeOneOffCommandArgs(params.dialect), operand],
    cwd: { root: 'workspace', relativePath: '' },
    ...(operation === 'import' ? { requiredFiles: [operand] } : {}),
    unsetEnvKeys: params.ownHome ? ['OPENCODE_DB'] : ['XDG_DATA_HOME', 'OPENCODE_DB'],
  }, { signal: params.context.signal });
  const { observed } = result.termination;
  if (observed.kind !== 'exit' || observed.exitCode !== 0) {
    throw new Error(Buffer.from(result.stderr).toString('utf8').trim() || 'OpenCode could not import the conversation');
  }
}

/** OpenCode imports from a file only. Its data stays where the started server reads it. */
async function importOpenCodeSession(params: OpenCodeCommandContext, exportJson: string): Promise<void> {
  const folder = createSecureTempDirectorySync({ prefix: 'opencode-handoff' });
  try {
    const file = join(folder.path, 'session.json');
    await writeFile(file, exportJson, { mode: 0o600 });
    await runOpenCodeSessionCommand(params, 'import', file);
  } finally {
    await cleanUpAfterHandoff(params.context, folder.cleanup);
  }
}

/** OpenCode 2 neither adds messages to a conversation it has nor changes its folder on import. */
async function replaceOpenCodeSession(
  params: OpenCodeCommandContext,
  sessionId: string,
  earlierExportJson: string,
  exportJson: string,
): Promise<void> {
  try {
    await runOpenCodeSessionCommand(params, 'delete', sessionId);
    await importOpenCodeSession(params, exportJson);
  } catch (error) {
    // Also when the person stopped the move: its signal must not stop the way back.
    const context = { ...params.context, signal: new AbortController().signal };
    await cleanUpAfterHandoff(context, async () => await importOpenCodeSession({ ...params, context }, earlierExportJson));
    throw error;
  }
}

async function isSameFolder(left: string | null, right: string): Promise<boolean> {
  if (left === null) return false;
  const [a, b] = await Promise.all([left, right].map(async path => await realpath(path).catch(() => path)));
  return a === b;
}

function isMissingAgent(error: unknown): boolean {
  return isPluginError(error) && error.code === SPAWN_SESSION_ERROR_CODES.AGENT_CLI_MISSING;
}

async function readInstalledGeneration(context: PluginInvocationContext, refuseMissing: boolean): Promise<OpenCodeServerDialect | null> {
  return await resolveOpenCodeManagedServerDialect({
    exec: context.services.exec,
    systemToolId: OPEN_CODE_SYSTEM_TOOL_ID,
    requireKnownGeneration: true,
    signal: context.signal,
  }).then(({ dialect }) => dialect, (error: unknown) => {
    if (refuseMissing && isMissingAgent(error)) throw error;
    // An installed executable can be present without reporting a recognized generation.
    context.signal?.throwIfAborted();
    return null;
  });
}

function describeGenerationMismatch(from: string, to: OpenCodeServerDialect): string {
  const [source, target] = [from, to].map(dialect => dialect === 'v2' ? 'OpenCode 2' : 'OpenCode 1');
  return `This conversation was made with ${source}. The other computer has ${target}, which can't open it.`;
}

export const openCodeHandoffSurface = {
    evaluateAvailability: async ({ operation, metadata, bundleFormat, guest, ownHome }, context) => {
      // Without a home of the Session's own, reading and importing use the computer owner's OpenCode data.
      if (guest && !ownHome) {
        return {
          available: false,
          reasonCode: 'guest_unsupported',
          safeMessage: 'An OpenCode conversation can only be moved from and to your own computer.',
        };
      }
      const onServer = bundleFormat === SERVER_BUNDLE_FORMAT
        || (operation === 'exportBundle' && readOpenCodeSessionAffinityFromMetadata(metadata).serverBaseUrlExplicit === true);
      if (guest && onServer) return { available: false, reasonCode: 'guest_unsupported', safeMessage: OWN_SERVER_REFUSAL };
      if (operation === 'exportBundle') {
        if (onServer) return { available: true, bundleFormat: SERVER_BUNDLE_FORMAT };
        const generation = await readInstalledGeneration(context, false);
        return { available: true, ...(generation ? { bundleFormat: generation } : {}) };
      }
      // The guest check decides custody. The receiving preflight checks the installed generation once for everyone.
      if (guest || !bundleFormat || onServer) return { available: true };
      const generation = await readInstalledGeneration(context, true);
      return generation === null || generation === bundleFormat ? { available: true } : {
        available: false,
        reasonCode: 'session_state_unsupported',
        safeMessage: describeGenerationMismatch(bundleFormat, generation),
      };
    },
    extractMediaScannableRecords: ({ bundle }) =>
      extractOpenCodeSessionHandoffAgentBundleRecords(bundle),
    exportBundle: async (params, context) => {
      const providerSessionId = params.sessionId;
      if (!isNativeOpenCodeSessionId(providerSessionId)) {
        return {
          ok: false,
          code: 'bundle_invalid',
          message: 'OpenCode handoff export requires a native OpenCode session id',
        };
      }

      try {
        const affinity = readOpenCodeSessionAffinityFromMetadata(params.metadata);
        const { exportJson } = await readOpenCodeSessionFromServer({
          context,
          source: readSessionSource(params.directory, affinity, params.environmentVariables !== undefined),
          sessionId: providerSessionId,
        });
        if (exportJson === null) {
          return { ok: false, code: 'handoff_failed', message: `OpenCode no longer has the conversation ${providerSessionId}` };
        }
        const bundle: OpenCodeSessionBundle = {
          agentId: 'opencode',
          remoteSessionId: providerSessionId,
          exportJsonBase64: Buffer.from(exportJson, 'utf8').toString('base64'),
          affinity,
        };
        return { ok: true, value: { bundle } };
      } catch (error) {
        return {
          ok: false,
          code: 'handoff_failed',
          message: error instanceof Error ? error.message : 'OpenCode handoff export failed',
        };
      }
    },
    importBundle: async (params, context) => {
      const bundle = params.bundle as Partial<OpenCodeSessionBundle>;
      if (bundle.agentId !== 'opencode' || typeof bundle.remoteSessionId !== 'string' || typeof bundle.exportJsonBase64 !== 'string') {
        return {
          ok: false,
          code: 'bundle_invalid',
          message: 'OpenCode handoff import received unsupported bundle',
        };
      }
      if (!isNativeOpenCodeSessionId(bundle.remoteSessionId)) {
        return {
          ok: false,
          code: 'bundle_invalid',
          message: 'OpenCode handoff import requires a native OpenCode session id',
        };
      }
      const exportJson = readPaddedBase64DecodedLength(bundle.exportJsonBase64) === null
        ? '' : Buffer.from(bundle.exportJsonBase64, 'base64').toString('utf8');
      const incoming = readOpenCodeSessionExport(exportJson, bundle.remoteSessionId);
      if (!incoming) {
        return {
          ok: false,
          code: 'bundle_invalid',
          message: 'The transferred OpenCode conversation is incomplete or damaged',
        };
      }

      try {
        const ownHome = params.environmentVariables !== undefined;
        const source = readSessionSource(params.targetDirectory, bundle.affinity, ownHome);
        const imported = importedSessionResult({
          providerSessionId: bundle.remoteSessionId,
          targetDirectory: params.targetDirectory,
          source,
        });
        const target = await readOpenCodeSessionFromServer({
          context,
          source,
          sessionId: bundle.remoteSessionId,
        }).catch((error: unknown) => {
          if (!source.baseUrl) throw error;
          throw new Error(`This computer can't open the conversation on the OpenCode server ${source.baseUrl}: ${
            error instanceof Error ? error.message : 'no answer'}`, { cause: error });
        });
        if (target.exportJson !== null) {
          const present = readOpenCodeSessionExport(target.exportJson, bundle.remoteSessionId);
          const isBeginning = present?.messages.every((message, index) => message === incoming.messages[index]) ?? false;
          const isComplete = isBeginning && present?.messages.length === incoming.messages.length;
          // A server the person runs works in its own computer's folders.
          if (isComplete && (target.dialect === 'v1' || source.baseUrl
            || await isSameFolder(present?.directory ?? null, params.targetDirectory))) return imported;
          if (!isBeginning || (target.dialect === 'v2' && (source.baseUrl || target.hasChildren))) {
            return {
              ok: false,
              code: 'target_identity_conflict',
              message: isBeginning
                ? 'This computer has an earlier copy of this conversation, and OpenCode 2 can\'t continue it here with what changed'
                : `This computer already has the OpenCode conversation ${bundle.remoteSessionId} with other messages`,
            };
          }
        }
        if (source.baseUrl) {
          return {
            ok: false,
            code: 'target_import_failed',
            message: `The OpenCode server ${source.baseUrl} does not have this conversation`,
          };
        }
        if (target.dialect !== incoming.dialect) {
          return {
            ok: false,
            code: 'agent_version_unsupported',
            message: describeGenerationMismatch(incoming.dialect, target.dialect),
          };
        }
        const command = { context, dialect: target.dialect, ownHome };
        // OpenCode 1 adds the messages it doesn't have yet.
        if (target.dialect === 'v2' && target.exportJson !== null) {
          await replaceOpenCodeSession(command, bundle.remoteSessionId, target.exportJson, exportJson);
        } else {
          await importOpenCodeSession(command, exportJson);
        }
        return imported;
      } catch (error) {
        if (isMissingAgent(error)) throw error;
        return {
          ok: false,
          code: 'target_import_failed',
          message: error instanceof Error ? error.message : 'OpenCode handoff import failed',
        };
      }
    },
} satisfies AgentRuntimeHandoffSurface;
