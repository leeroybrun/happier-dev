const EXTERNAL_SESSION_TRANSCRIPT_READ_AFTER_ACTION_ID: typeof import('@happier-dev/protocol/actions/actionIds').EXTERNAL_SESSION_TRANSCRIPT_READ_AFTER_ACTION_ID = 'sessions.external.transcript.readAfter';
import type { z } from 'zod/mini';
import type { ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { ActionApprovalRequestCreatedResult, ActionSpec } from '@happier-dev/protocol/actions';
import { EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES } from '@happier-dev/protocol/actions/externalActionLimits';
import { ExternalActionRequestIdV1Schema } from '@happier-dev/protocol/actions/externalActionRequestId';
import { allowsApiTokenContentDelegation, API_TOKEN_COMPUTER_NOT_INCLUDED_REFUSAL, API_TOKEN_ENCRYPTED_CONTENT_REFUSAL, API_TOKEN_PRESENT_USER_REFUSAL, API_TOKEN_SESSION_NOT_INCLUDED_REFUSAL } from '@happier-dev/protocol/auth/accountApiTokenCredentialV1';
import type { AccountApiTokenChildCreateRequestV1, AccountApiTokenSelfV1, AccountApiTokensCreateActionOutputV1, AccountApiTokensRevokeActionOutputV1 } from '@happier-dev/protocol/auth/accountApiTokens';
import { SessionIdSchema } from '@happier-dev/protocol/sessions/idsV1';
import { buildAccountStoredContentCompatibilityHttpHeadersV1, CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION } from '@happier-dev/protocol/clientCompatibility/accountStoredContentCompatibilityV1';
import type { WorkflowProjectTargetV1 } from '@happier-dev/protocol/workflows';
import { createHttpExchange } from '#http';
import type { HttpExchange, HttpResponse, HttpResponseBody } from './http/httpExchange.js';

import { createGeneratedActions, MUTATING_PUBLIC_ACTION_IDS } from './actions/generated.js';
import {
  readActionSpecRequesterAccountContentDemand,
  getPublicActionInputSchema,
  getPublicActionOutputSchema,
  isPublicActionSpec,
  loadSdkActionSpec,
  projectActionSpecMachineRuntimeDemand,
} from './actions/loadPublicActionSpec.js';
import { createClientCredential, waitForClientMaterial, type ClientCredential } from './clientCredential.js';
import { waitForClientCleanupGrace } from './cleanupGrace.js';
import { HappierActionError, HappierClientClosedError, HappierTransportError } from './errors.js';
import type { HappierEmbed } from './fluent/embed.js';
import { correspondenceOptions } from './fluent/boundActionCall.js';
import type { HappierSessionLiveOptions } from './live/types.js';
import {
  createMachineSessions,
  createSessions,
  type HappierMachineSessions,
  type HappierSessions,
} from './fluent/sessions.js';
import type {
  HappierMachine,
  MachineListOptions,
  ProtectedActionMaterial,
} from './machines.js';
import {
  createTranscriptIterable,
  startExecutionRunStream,
  type FollowTranscriptOptions,
  type HappierExecutionRunStream,
} from './subscriptions.js';
import type {
  ActionExecute,
  ActionExecutionOptions,
  ActionTarget,
  ContributedActionId,
  HappierConnectOptions,
  PublicActionExecutionResult,
  RawActionExecute,
} from './types.js';
import type {
  PublicActionId,
  PublicActionInputById,
  PublicActionResultById,
} from './actions/generated.js';

let externalActionApiPromise: Promise<typeof import('@happier-dev/protocol/actions/externalActionApi')> | undefined;
function loadExternalActionApi() {
  externalActionApiPromise ??= import('@happier-dev/protocol/actions/externalActionApi');
  return externalActionApiPromise;
}

let externalActionEncryptionPromise: Promise<typeof import('@happier-dev/protocol/actions/externalActionEncryption')> | undefined;
function loadExternalActionEncryption() {
  externalActionEncryptionPromise ??= import('@happier-dev/protocol/actions/externalActionEncryption');
  return externalActionEncryptionPromise;
}

let accountApiTokensPromise: Promise<typeof import('@happier-dev/protocol/auth/accountApiTokens')> | undefined;
function loadAccountApiTokens() {
  accountApiTokensPromise ??= import('@happier-dev/protocol/auth/accountApiTokens');
  return accountApiTokensPromise;
}

let machinesModulePromise: Promise<typeof import('./machines.js')> | undefined;
function loadMachinesModule() {
  machinesModulePromise ??= import('./machines.js');
  return machinesModulePromise;
}

function loadHomeReportedPlainModule() {
  return import('./homeReportedPlain.js');
}

let embedModulePromise: Promise<typeof import('./fluent/embed.js')> | undefined;
function loadEmbedModule() {
  embedModulePromise ??= import('./fluent/embed.js');
  return embedModulePromise;
}

let sessionControllerModulePromise: Promise<typeof import('./live/sessionController.js')> | undefined;
function loadSessionControllerModule() {
  sessionControllerModulePromise ??= import('./live/sessionController.js');
  return sessionControllerModulePromise;
}

let openSessionDataKeyModulePromise: Promise<typeof import('./live/openSessionDataKey.js')> | undefined;
function loadOpenSessionDataKeyModule() {
  openSessionDataKeyModulePromise ??= import('./live/openSessionDataKey.js');
  return openSessionDataKeyModulePromise;
}

let homeDomainActionFamilyPromise: Promise<typeof import('@happier-dev/protocol/actions/homeDomainActionFamily')> | undefined;
function loadHomeDomainActionFamily() {
  homeDomainActionFamilyPromise ??= import('@happier-dev/protocol/actions/homeDomainActionFamily');
  return homeDomainActionFamilyPromise;
}

let machinePoolOutputModulesPromise: Promise<readonly [
  typeof import('@happier-dev/protocol/machines/pools/actionsV1'),
  typeof import('@happier-dev/protocol/machines/pools/v1'),
  typeof import('@happier-dev/protocol/crypto/privateLabelV1'),
]> | undefined;
function loadMachinePoolOutputModules() {
  machinePoolOutputModulesPromise ??= Promise.all([
    import('@happier-dev/protocol/machines/pools/actionsV1'),
    import('@happier-dev/protocol/machines/pools/v1'),
    import('@happier-dev/protocol/crypto/privateLabelV1'),
  ]);
  return machinePoolOutputModulesPromise;
}

let actionExecutionResultPromise: Promise<typeof import('@happier-dev/protocol/actions/actionExecutionResult')> | undefined;
function loadActionExecutionResult() {
  actionExecutionResultPromise ??= import('@happier-dev/protocol/actions/actionExecutionResult');
  return actionExecutionResultPromise;
}

let actionInputJsonSchemaValidationPromise: Promise<typeof import('@happier-dev/protocol/actions/actionInputJsonSchemaValidation')> | undefined;
function loadActionInputJsonSchemaValidation() {
  actionInputJsonSchemaValidationPromise ??= import('@happier-dev/protocol/actions/actionInputJsonSchemaValidation');
  return actionInputJsonSchemaValidationPromise;
}

let sessionReadsModulePromise: Promise<typeof import('@happier-dev/protocol/actions/specs/session/reads')> | undefined;
function loadSessionReadsModule() {
  sessionReadsModulePromise ??= import('@happier-dev/protocol/actions/specs/session/reads');
  return sessionReadsModulePromise;
}

let qualifiedActionIdModulePromise: Promise<typeof import('@happier-dev/protocol/plugins/actions/qualifiedActionId')> | undefined;
function loadQualifiedActionIdModule() {
  qualifiedActionIdModulePromise ??= import('@happier-dev/protocol/plugins/actions/qualifiedActionId');
  return qualifiedActionIdModulePromise;
}

let accountEncryptionModePromise: Promise<typeof import('@happier-dev/protocol/account/encryptionMode')> | undefined;
function loadAccountEncryptionMode() {
  accountEncryptionModePromise ??= import('@happier-dev/protocol/account/encryptionMode');
  return accountEncryptionModePromise;
}

let accountScopedCipherPromise: Promise<typeof import('@happier-dev/protocol/crypto/accountScopedCipher')> | undefined;
function loadAccountScopedCipher() {
  accountScopedCipherPromise ??= import('@happier-dev/protocol/crypto/accountScopedCipher');
  return accountScopedCipherPromise;
}

let apiTokenGrantModulePromise: Promise<typeof import('@happier-dev/protocol/auth/apiTokenGrant')> | undefined;
function loadApiTokenGrantModule() {
  apiTokenGrantModulePromise ??= import('@happier-dev/protocol/auth/apiTokenGrant');
  return apiTokenGrantModulePromise;
}

let sessionSpawnNewInputV2ModulePromise: Promise<typeof import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2')> | undefined;
function loadSessionSpawnNewInputV2Module() {
  sessionSpawnNewInputV2ModulePromise ??= import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2');
  return sessionSpawnNewInputV2ModulePromise;
}

let sessionListQueryActionModulePromise: Promise<typeof import('@happier-dev/protocol/sessions/awareness/action')> | undefined;
function loadSessionListQueryActionModule() {
  sessionListQueryActionModulePromise ??= import('@happier-dev/protocol/sessions/awareness/action');
  return sessionListQueryActionModulePromise;
}

let privateLabelV1ModulePromise: Promise<typeof import('@happier-dev/protocol/crypto/privateLabelV1')> | undefined;
function loadPrivateLabelV1Module() {
  privateLabelV1ModulePromise ??= import('@happier-dev/protocol/crypto/privateLabelV1');
  return privateLabelV1ModulePromise;
}

let externalSessionDaemonRpcPromise: Promise<typeof import('@happier-dev/protocol/sessions/external/daemonRpcV1')> | undefined;
function loadExternalSessionDaemonRpc() {
  externalSessionDaemonRpcPromise ??= import('@happier-dev/protocol/sessions/external/daemonRpcV1');
  return externalSessionDaemonRpcPromise;
}

const utf8Decoder = new TextDecoder();
const admittedExternalActionTargets = new WeakSet<object>();

let childTokenCreateInputSchema: z.ZodMiniType | undefined;
async function getChildTokenCreateInputSchema() {
  if (!childTokenCreateInputSchema) {
    const [{ z }, { AccountApiTokenChildCreateRequestV1Schema, AccountApiTokenLabelV1Schema }] = await Promise.all([
      import('zod/mini'),
      loadAccountApiTokens(),
    ]);
    childTokenCreateInputSchema = z.extend(
      z.omit(AccountApiTokenChildCreateRequestV1Schema, { tokenId: true, label: true, sessionKeys: true }),
      { label: AccountApiTokenLabelV1Schema },
    );
  }
  return childTokenCreateInputSchema;
}

function requireMachineId(value: string): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 256 || value.trim() !== value) {
    throw new TypeError('machineId must be a valid external Action target identifier');
  }
  return value;
}

function requireSessionId(value: string): string {
  const parsed = SessionIdSchema.safeParse(value);
  if (!parsed.success) {
    throw new TypeError('sessionId must be a valid Happier Session identifier');
  }
  return parsed.data;
}

/**
 * Request identities consume the one Protocol-owned external Action request-id
 * schema exactly: the original value is sent unchanged, 1-128 code units are
 * admitted, Unicode is allowed, and outer whitespace is rejected — never
 * trimmed into a different correlation identity.
 */
function requireExternalActionRequestId(value: string): string {
  const parsed = ExternalActionRequestIdV1Schema.safeParse(value);
  if (!parsed.success) {
    throw new TypeError('requestId must be 1-128 code units with no outer whitespace');
  }
  return parsed.data;
}

function resolveActionRequestId(requestId: string | undefined, generate: true): string;
function resolveActionRequestId(requestId: string | undefined, generate: boolean): string | undefined;
function resolveActionRequestId(requestId: string | undefined, generate: boolean): string | undefined {
  if (requestId !== undefined) return requireExternalActionRequestId(requestId);
  return generate ? globalThis.crypto.randomUUID() : undefined;
}

function normalizeEndpoint(endpoint: string | URL): URL {
  const parsed = endpoint instanceof URL ? new URL(endpoint.href) : new URL(endpoint);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new TypeError('endpoint must use http or https');
  }
  parsed.pathname = `${parsed.pathname.replace(/\/+$/u, '')}/`;
  parsed.search = '';
  parsed.hash = '';
  return parsed;
}

function combinedSignal(signal: AbortSignal | undefined, closeSignal: AbortSignal): AbortSignal {
  return signal === undefined ? closeSignal : AbortSignal.any([signal, closeSignal]);
}


class ExternalActionResponseBodyTooLargeError extends Error {
  constructor() {
    super('The Happier API response exceeded the external Action response limit.');
    this.name = 'ExternalActionResponseBodyTooLargeError';
  }
}

function rejectOversizedExternalActionResponse(body: HttpResponseBody): never {
  const error = new ExternalActionResponseBodyTooLargeError();
  // Stop an oversized response immediately rather than retaining its connection
  // or browser stream until the endpoint finishes sending it.
  body.once?.('error', () => undefined);
  body.destroy();
  throw error;
}

function declaredResponseByteLength(
  headers: Readonly<Record<string, string | string[] | undefined>>,
): number | undefined {
  const raw = responseHeader(headers, 'content-length');
  if (raw === undefined || !/^[0-9]+$/u.test(raw)) return undefined;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

/**
 * The server and daemon both cap one complete public Action response envelope.
 * Enforce that same ceiling while consuming the body so a misconfigured endpoint
 * cannot turn a finite API contract into an unbounded SDK allocation.
 */
async function readExternalActionResponseJson(
  body: HttpResponseBody,
  headers: Readonly<Record<string, string | string[] | undefined>>,
  maximumBytes = EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES,
): Promise<unknown> {
  const declaredLength = declaredResponseByteLength(headers);
  if (declaredLength !== undefined && declaredLength > maximumBytes) {
    rejectOversizedExternalActionResponse(body);
  }

  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  for await (const chunk of body) {
    byteLength += chunk.byteLength;
    if (byteLength > maximumBytes) {
      rejectOversizedExternalActionResponse(body);
    }
    chunks.push(chunk);
  }

  let bytes: Uint8Array;
  if (chunks.length === 1) {
    bytes = chunks[0]!;
  } else {
    bytes = new Uint8Array(byteLength);
    let offset = 0;
    for (let i = 0; i < chunks.length; i += 1) {
      const chunk = chunks[i]!;
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  }
  return JSON.parse(utf8Decoder.decode(bytes));
}

async function projectTransportError(
  body: unknown,
  mode: 'ordinary' | 'credential_bootstrap' | 'protected_action',
  expectedRequestId?: string,
): Promise<Readonly<{ code?: string; details?: unknown; failureCause?: ActionFailureCauseV1 }>> {
  if (mode === 'credential_bootstrap') {
    const { AccountApiTokensServerErrorV1Schema } = await loadAccountApiTokens();
    const apiTokenError = AccountApiTokensServerErrorV1Schema.safeParse(body);
    return apiTokenError.success ? { code: apiTokenError.data.error } : {};
  }
  const { ExternalActionHttpErrorSchema } = await loadExternalActionApi();
  const externalActionError = ExternalActionHttpErrorSchema.safeParse(body);
  if (externalActionError.success) {
    if ('requestId' in externalActionError.data
      && externalActionError.data.requestId !== undefined
      && externalActionError.data.requestId !== expectedRequestId) return {};
    const code = 'code' in externalActionError.data
      ? externalActionError.data.code
      : externalActionError.data.error;
    const refusal = externalActionError.data;
    if (refusal.error === 'credential_scope_denied' && refusal.diagnostic && 'grantReason' in refusal.diagnostic) {
      // Keep the closed HTTP envelope for the caller's refusal projector.
      // The response's free-form details are outside the protected boundary.
      const cause = refusal.failureCause === undefined ? {} : { failureCause: refusal.failureCause };
      return {
        code,
        details: {
          error: refusal.error,
          diagnostic: refusal.diagnostic,
          ...(refusal.requestId === undefined ? {} : { requestId: refusal.requestId }),
          ...cause,
        },
        ...cause,
      };
    }
    return {
      code,
      ...('failureCause' in externalActionError.data && externalActionError.data.failureCause !== undefined
        ? { failureCause: externalActionError.data.failureCause }
        : {}),
      ...('phase' in externalActionError.data && externalActionError.data.phase !== undefined
        ? { details: { phase: externalActionError.data.phase } }
        : 'diagnostic' in externalActionError.data
        && externalActionError.data.diagnostic !== undefined
        ? { details: externalActionError.data.diagnostic }
        : {}),
    };
  }
  if (mode !== 'ordinary' || body === null || typeof body !== 'object') return {};
  const candidate = body as Readonly<{ error?: unknown }>;
  return typeof candidate.error === 'string' ? { code: candidate.error } : {};
}

function responseHeader(
  headers: Readonly<Record<string, string | string[] | undefined>>,
  name: string,
): string | undefined {
  const value = headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

async function parseDeferredApprovalRequest(
  value: unknown,
  actionId: string,
  requestId?: string,
): Promise<ActionApprovalRequestCreatedResult | null> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Readonly<Record<string, unknown>>;
  if (candidate.kind !== 'approval_request_created') return null;

  const { ActionApprovalRequestCreatedResultSchema } = await loadActionExecutionResult();
  const parsed = ActionApprovalRequestCreatedResultSchema.safeParse(value);
  if (!parsed.success || parsed.data.actionId !== actionId) {
    throw new HappierTransportError(
      'The Happier Action API returned an invalid approval result.',
      { details: value, requestId },
    );
  }
  return parsed.data;
}

export type HappierActions = ReturnType<typeof createGeneratedActions> & Readonly<{
  execute: RawActionExecute;
  get: (
    input: PublicActionInputById['action.spec.get'],
    options?: ActionExecutionOptions,
  ) => Promise<PublicActionExecutionResult<'action.spec.get'>>;
  search: (
    input: PublicActionInputById['action.spec.search'],
    options?: ActionExecutionOptions,
  ) => Promise<PublicActionExecutionResult<'action.spec.search'>>;
  invoke: (
    action: ContributedActionId,
    input: PublicActionInputById['action.invoke']['input'],
    options?: ActionExecutionOptions,
  ) => Promise<PublicActionExecutionResult<'action.invoke'>>;
}>;

/** Per-call controls for an Action client already bound to one Machine. */
export type HappierMachineActionExecutionOptions = Readonly<
  Omit<ActionExecutionOptions, 'target'> & { project?: WorkflowProjectTargetV1 }
>;

export type HappierMachineActionExecute = <K extends PublicActionId>(
  actionId: K,
  input: PublicActionInputById[K],
  options?: HappierMachineActionExecutionOptions,
) => Promise<PublicActionExecutionResult<K>>;

type MachineBoundActionMethods<T> = T extends (
  input: infer Input,
  options?: ActionExecutionOptions,
) => infer Result
  ? (input: Input, options?: HappierMachineActionExecutionOptions) => Result
  : T extends object
    ? Readonly<{ [K in keyof T]: MachineBoundActionMethods<T[K]> }>
    : T;

/** The generated Action tree with routing fixed by `client.machine(machineId)`. */
export type HappierMachineActions = MachineBoundActionMethods<ReturnType<typeof createGeneratedActions>> & Readonly<{
  execute: HappierMachineActionExecute;
  get: (
    input: PublicActionInputById['action.spec.get'],
    options?: HappierMachineActionExecutionOptions,
  ) => Promise<PublicActionExecutionResult<'action.spec.get'>>;
  search: (
    input: PublicActionInputById['action.spec.search'],
    options?: HappierMachineActionExecutionOptions,
  ) => Promise<PublicActionExecutionResult<'action.spec.search'>>;
  invoke: (
    action: ContributedActionId,
    input: PublicActionInputById['action.invoke']['input'],
    options?: HappierMachineActionExecutionOptions,
  ) => Promise<PublicActionExecutionResult<'action.invoke'>>;
}>;

export type HappierExecutionRuns<TOptions extends ActionExecutionOptions = ActionExecutionOptions> = Readonly<{
  startStream: (
    input: PublicActionInputById['execution.run.stream.start'],
    options?: TOptions,
  ) => Promise<HappierExecutionRunStream>;
}>;

/**
 * The endpoint does not serve the Machine bootstrap projection at all. That is
 * not evidence about the target Machine, so it must not be confused with a
 * Runner whose published key failed to resolve.
 */
const MACHINE_BOOTSTRAP_UNAVAILABLE = Symbol('happier.sdk.machineBootstrapUnavailable');

/**
 * Only a route the endpoint does not serve states that. A network, auth or
 * availability failure is evidence about this read, not about the projection,
 * and it keeps its own typed error instead of moving the failure to the target.
 */
function isMachineBootstrapNotServed(error: unknown): boolean {
  return error instanceof HappierTransportError
    && (error.status === 404 || error.status === 405);
}

export type HappierMachineExecutionRuns = HappierExecutionRuns<HappierMachineActionExecutionOptions>;

/** Home-owned token operations, independent of a Machine or Action target. */
export type HappierApiTokens = Readonly<{
  /** `label` is plaintext; the SDK seals it for the new token in the Account's current mode. */
  createChild: (
    input: Omit<AccountApiTokenChildCreateRequestV1, 'tokenId' | 'label' | 'sessionKeys'> & Readonly<{ label: string }>,
    options?: Readonly<{ signal?: AbortSignal }>,
  ) => Promise<AccountApiTokensCreateActionOutputV1>;
  revokeChild: (
    tokenId: string,
    options?: Readonly<{ signal?: AbortSignal }>,
  ) => Promise<AccountApiTokensRevokeActionOutputV1>;
  self: (options?: Readonly<{ signal?: AbortSignal }>) => Promise<AccountApiTokenSelfV1>;
}>;

export type HappierClient = Readonly<{
  actions: HappierActions;
  apiTokens: HappierApiTokens;
  embed: HappierEmbed;
  machines: Readonly<{
    list: (options?: MachineListOptions) => Promise<readonly HappierMachine[]>;
  }>;
  sessions: HappierSessions;
  runs: HappierExecutionRuns;
  machine: (machineId: string) => HappierMachineClient;
  close: () => Promise<void>;
}>;

export type HappierMachineClient = Readonly<
  Omit<HappierClient, 'actions' | 'machine' | 'sessions' | 'runs' | 'embed'> & Readonly<{
    actions: HappierMachineActions;
    sessions: HappierMachineSessions;
    runs: HappierMachineExecutionRuns;
    machine: (machineId: string) => HappierMachineClient;
  }>
>;

type MachineActionTarget = Extract<ActionTarget, { kind: 'machine' }>;

type ClientCloseCleanup = () => Promise<void>;

type ClientLifecycle = Readonly<{
  controller: AbortController;
  http: HttpExchange;
  socketOptions: NonNullable<HappierConnectOptions['transport']>['socketOptions'];
  isClosed: () => boolean;
  close: () => Promise<void>;
  registerCloseCleanup: (cleanup: ClientCloseCleanup) => () => void;
}>;

function createClientLifecycle(disposeCredential: () => void, transport?: HappierConnectOptions['transport']): ClientLifecycle {
  const controller = new AbortController();
  const http = createHttpExchange(transport?.fetch);
  const { socketOptions, dispose: disposeTransport } = transport ?? {};
  const cleanup = new Set<ClientCloseCleanup>();
  let closePromise: Promise<void> | undefined;

  const registerCloseCleanup = (finalizer: ClientCloseCleanup) => {
    cleanup.add(finalizer);
    return () => cleanup.delete(finalizer);
  };
  const close = (): Promise<void> => {
    if (closePromise !== undefined) return closePromise;

    let resolveClose: (() => void) | undefined;
    let rejectClose: ((reason?: unknown) => void) | undefined;
    closePromise = new Promise<void>((resolve, reject) => {
      resolveClose = resolve;
      rejectClose = reject;
    });

    controller.abort(new HappierClientClosedError());
    void (async () => {
      try {
        await waitForClientCleanupGrace(Promise.allSettled([...cleanup].map((finalizer) => finalizer())));
        try {
          await http.close();
        } finally {
          await disposeTransport?.();
        }
        resolveClose?.();
      } catch (error) {
        rejectClose?.(error);
      } finally {
        disposeCredential();
      }
    })();
    return closePromise;
  };

  return {
    controller,
    http,
    socketOptions,
    isClosed: () => controller.signal.aborted,
    close,
    registerCloseCleanup,
  };
}

function assertMachineBoundTarget(
  target: unknown,
  boundTarget: MachineActionTarget,
  requestId?: string,
): void {
  if (target === undefined) return;
  if (target !== null && typeof target === 'object') {
    const candidate = target as Readonly<{ kind?: unknown; machineId?: unknown }>;
    if (candidate.kind === 'machine' && candidate.machineId === boundTarget.machineId) return;
  }
  throw new HappierTransportError(
    'A machine-bound Happier client cannot execute an Action against a different target.',
    {
      code: 'machine_target_conflict',
      details: { requestedTarget: target, boundTarget },
      requestId,
    },
  );
}

async function bindMachineActionExecutionOptions(
  options: ActionExecutionOptions | HappierMachineActionExecutionOptions | undefined,
  boundTarget: MachineActionTarget,
  getBareTarget: () => Promise<MachineActionTarget>,
): Promise<ActionExecutionOptions> {
  const runtimeOptions = options as Readonly<
    ActionExecutionOptions & { project?: WorkflowProjectTargetV1 }
  > | undefined;
  assertMachineBoundTarget(runtimeOptions?.target, boundTarget, runtimeOptions?.requestId);
  const targetFromRuntime = runtimeOptions?.target?.kind === 'machine'
    ? runtimeOptions.target
    : undefined;
  const project = runtimeOptions?.project ?? targetFromRuntime?.project;
  let target: MachineActionTarget;
  if (project === undefined) {
    target = await getBareTarget();
  } else {
    const { ExternalActionTargetV1Schema } = await loadExternalActionApi();
    const parsedTarget = ExternalActionTargetV1Schema.safeParse({
      kind: 'machine',
      machineId: boundTarget.machineId,
      project,
    });
    if (!parsedTarget.success || parsedTarget.data.kind !== 'machine') {
      throw new HappierTransportError(
        'A machine-bound Happier client cannot execute an Action against a project on a different Machine.',
        {
          code: 'machine_target_conflict',
          details: { requestedProject: project, boundTarget },
          requestId: runtimeOptions?.requestId,
        },
      );
    }
    target = Object.freeze(parsedTarget.data);
    admittedExternalActionTargets.add(target);
  }
  return {
    ...(runtimeOptions?.signal ? { signal: runtimeOptions.signal } : {}),
    ...(runtimeOptions?.requestId !== undefined ? { requestId: runtimeOptions.requestId } : {}),
    target,
  };
}

function createActions(execute: RawActionExecute): HappierActions {
  const generated = createGeneratedActions(execute);
  const actions = Object.defineProperties(
    {},
    {
      ...Object.getOwnPropertyDescriptors(generated),
      execute: { value: execute, enumerable: true, writable: false, configurable: false },
      get: {
        value: (input: PublicActionInputById['action.spec.get'], options?: ActionExecutionOptions) => (
          execute('action.spec.get', input, options)
        ),
        enumerable: true,
        writable: false,
        configurable: false,
      },
      search: {
        value: (input: PublicActionInputById['action.spec.search'], options?: ActionExecutionOptions) => (
          execute('action.spec.search', input, options)
        ),
        enumerable: true,
        writable: false,
        configurable: false,
      },
      invoke: {
        value: async (action: ContributedActionId, input: PublicActionInputById['action.invoke']['input'], options?: ActionExecutionOptions) => {
          const identity = typeof action === 'string'
            ? (await loadQualifiedActionIdModule()).parseQualifiedPluginActionId(action)
            : action;
          if (identity === null) {
            throw new TypeError(
              'Contributed Action id must use the canonical <pluginId>/actions/<localId> spelling.',
            );
          }
          return execute('action.invoke', { action: identity, input }, options);
        },
        enumerable: true,
        writable: false,
        configurable: false,
      },
    },
  ) as HappierActions;
  return Object.freeze(actions);
}

function createMachineActions(execute: RawActionExecute): HappierMachineActions {
  return createActions(execute);
}

function createClient(
  endpoint: URL,
  credential: ClientCredential,
  lifecycle: ClientLifecycle,
): HappierClient;
function createClient(
  endpoint: URL,
  credential: ClientCredential,
  lifecycle: ClientLifecycle,
  defaultTarget: MachineActionTarget,
): HappierMachineClient;
function createClient(
  endpoint: URL,
  credential: ClientCredential,
  lifecycle: ClientLifecycle,
  defaultTarget?: MachineActionTarget,
): HappierClient | HappierMachineClient {
  const baseHeaders: Readonly<Record<string, string>> = Object.freeze({
    ...buildAccountStoredContentCompatibilityHttpHeadersV1(CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION),
    authorization: `Bearer ${credential.bearer}`,
  });
  const jsonHeaders: Readonly<Record<string, string>> = Object.freeze({
    ...baseHeaders,
    'content-type': 'application/json',
  });
  const readEncryptionAccess = async (allowAfterClose = false) => {
    const { ACCOUNT_API_TOKEN_ENCRYPTION_ACCESS_HTTP_PATH_V1 } = await loadAccountApiTokens();
    return requestJson({
      path: ACCOUNT_API_TOKEN_ENCRYPTION_ACCESS_HTTP_PATH_V1.slice(1), method: 'POST', body: '{}', allowAfterClose,
    });
  };
  const requestJson = async (params: Readonly<{
    path: string;
    method: 'GET' | 'POST';
    body?: string;
    requestId?: string;
    signal?: AbortSignal;
    allowAfterClose?: boolean;
    protectedResponse?: boolean;
    readEmbedRecipient?: boolean;
  }>): Promise<unknown> => {
    if (lifecycle.isClosed() && params.allowAfterClose !== true) {
      throw new HappierClientClosedError(params.requestId);
    }
    const requestSignal = params.allowAfterClose === true
      ? params.signal
      : combinedSignal(params.signal, lifecycle.controller.signal);
    let response: HttpResponse;
    try {
      const base = params.body === undefined ? baseHeaders : jsonHeaders;
      const headers = params.readEmbedRecipient
        ? { ...base, [(await import('@happier-dev/protocol/sessions/encryption/sessionDataKeyEnvelopes')).SESSION_DETAIL_EMBED_RECIPIENT_HEADER]: '1' }
        : base;
      response = await lifecycle.http.request(new URL(params.path, endpoint), {
        method: params.method,
        headers,
        ...(params.body === undefined ? {} : { body: params.body }),
        ...(requestSignal === undefined ? {} : { signal: requestSignal }),
      });
    } catch (error) {
      if (lifecycle.controller.signal.aborted && params.allowAfterClose !== true) {
        throw new HappierClientClosedError(params.requestId);
      }
      if (params.signal?.aborted) throw params.signal.reason;
      throw new HappierTransportError('Could not reach the Happier API.', {
        requestId: params.requestId,
        ...(credential.encryption ? {} : { cause: error }),
      });
    }

    const responseMaximumBytes = params.protectedResponse
      ? (await loadExternalActionApi()).EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES_V2
      : EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES;
    let body: unknown;
    try {
      body = await readExternalActionResponseJson(response.body, response.headers,
        responseMaximumBytes);
    } catch (error) {
      if (error instanceof ExternalActionResponseBodyTooLargeError) {
        throw new HappierTransportError(error.message, {
          code: 'response_too_large',
          status: response.statusCode,
          requestId: params.requestId,
          details: { maxSerializedBytes: responseMaximumBytes },
        });
      }
      if (lifecycle.controller.signal.aborted && params.allowAfterClose !== true) {
        throw new HappierClientClosedError(params.requestId);
      }
      if (params.signal?.aborted) throw params.signal.reason;
      if (response.statusCode < 200 || response.statusCode >= 300) {
        const retryReason = responseHeader(response.headers, 'x-happier-retry-reason');
        const code = credential.encryption && retryReason !== 'server_unavailable' ? undefined : retryReason;
        throw new HappierTransportError(
          code === 'server_unavailable'
            ? 'The Happier API is unavailable.'
            : `The Happier API returned HTTP ${response.statusCode}.`,
          { code, status: response.statusCode, requestId: params.requestId },
        );
      }
      throw new HappierTransportError('The Happier API returned invalid JSON.', {
        status: response.statusCode,
        requestId: params.requestId,
        ...(credential.encryption ? {} : { cause: error }),
      });
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      // Protected clients expose only the Protocol's bounded error vocabulary,
      // never arbitrary server strings or response details containing content.
      const transportError = await projectTransportError(
        body,
        params.protectedResponse || (params.protectedResponse === false && credential.encryption)
          ? 'protected_action'
          : credential.encryption
            ? 'credential_bootstrap'
            : 'ordinary',
        params.requestId,
      );
      const code = transportError.code;
      const { isSessionWithoutRequesterSignInCauseV1, SESSION_WITHOUT_REQUESTER_SIGN_IN_MESSAGE_V1 } =
        await import('@happier-dev/protocol/auth/restrictedMachineCredentialScope');
      const { MACHINE_MANAGE_REQUIRED, MACHINE_MANAGE_REQUIRED_MESSAGE } = await import('@happier-dev/protocol/machines/machineAccessV1');
      throw new HappierTransportError(
        code === 'present_user_required' ? API_TOKEN_PRESENT_USER_REFUSAL
          : code === 'session_key_pending' ? API_TOKEN_SESSION_NOT_INCLUDED_REFUSAL
          : code === MACHINE_MANAGE_REQUIRED ? MACHINE_MANAGE_REQUIRED_MESSAGE
          : isSessionWithoutRequesterSignInCauseV1(transportError.failureCause) ? SESSION_WITHOUT_REQUESTER_SIGN_IN_MESSAGE_V1
          : `The Happier API returned HTTP ${response.statusCode}${code ? ` (${code})` : ''}.`, {
        code,
        status: response.statusCode,
        failureCause: transportError.failureCause,
        ...(credential.encryption
          ? transportError.details === undefined ? {} : { details: transportError.details }
          : { details: body }),
        requestId: params.requestId,
      });
    }
    return body;
  };

  const requestApiToken = async (path: string, method: 'GET' | 'POST', body?: unknown, signal?: AbortSignal) => {
    try {
      return await requestJson({ path: path.slice(1), method,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal });
    } catch (error) {
      if (error instanceof HappierTransportError
        && (error.status === 404 || error.status === 405 || error.status === 501)) {
        throw new HappierTransportError('This endpoint does not support Home API-token operations.', {
          code: 'unsupported_endpoint', status: error.status,
        });
      }
      throw error;
    }
  };
  const invalidApiTokenOutput = () => new HappierTransportError('The Home returned an invalid API-token response.', {
    code: 'invalid_api_token_output',
  });
  const createChildToken = async (
    input: Parameters<HappierApiTokens['createChild']>[0],
    options?: Readonly<{ signal?: AbortSignal; accountEncryptionMode?: AccountApiTokenSelfV1['accountEncryptionMode'] }>,
  ): Promise<AccountApiTokensCreateActionOutputV1> => {
    const [
      {
        ACCOUNT_API_TOKEN_CHILDREN_CREATE_HTTP_PATH_V1, AccountApiTokensCreateActionOutputV1Schema,
        accountApiTokenLabelBindingV1,
      },
      { sealPrivateLabelV1 },
      childCreateSchema,
    ] = await Promise.all([
      loadAccountApiTokens(),
      loadPrivateLabelV1Module(),
      getChildTokenCreateInputSchema(),
    ]);
    const parsedInput = childCreateSchema.parse(input) as Omit<AccountApiTokenChildCreateRequestV1, 'tokenId' | 'label' | 'sessionKeys'> & Readonly<{ label: string }>;
    const tokenId = globalThis.crypto.randomUUID();
    const binding = accountApiTokenLabelBindingV1(tokenId);
    const self = options?.accountEncryptionMode === undefined ? await apiTokens.self(options)
      : { accountEncryptionMode: options.accountEncryptionMode, embedConfig: undefined };
    const { accountEncryptionMode } = self;
    // An Embed's children are its visitors. It makes them through `embed.createCredential`, which signs what they need.
    const signChild = accountEncryptionMode === 'e2ee' && self.embedConfig === null ? credential.encryption?.signChildToken : undefined;
    let label: ReturnType<typeof sealPrivateLabelV1>;
    if (accountEncryptionMode === 'plain') {
      const { admitReportedAccountMode, PLAIN_ACCOUNT_KEYS_HELD_REFUSAL, refuseUnverifiedPlain } = await loadHomeReportedPlainModule();
      refuseUnverifiedPlain(() => admitReportedAccountMode({ reported: 'plain',
        custody: credential.encryption ? 'active' : 'absent' }), PLAIN_ACCOUNT_KEYS_HELD_REFUSAL);
      label = sealPrivateLabelV1({ mode: 'plain', value: parsedInput.label, binding });
    } else {
      const unavailable = () => new HappierTransportError('This API token cannot seal an encrypted child label.', {
        code: 'private_label_unavailable',
      });
      // The Embed path carries the already-read parent mode; an ordinary token must be able to sign for its child.
      // Both ask Home for a purpose-specific public recipient and receive no Account secrets.
      if (options?.accountEncryptionMode === undefined && !signChild) throw unavailable();
      const {
        ACCOUNT_API_TOKEN_SELF_HTTP_PATH_V1, ACCOUNT_API_TOKEN_EMBED_CHILD_LABEL_RECIPIENT_V1,
        AccountApiTokenSelfResponseV1Schema,
      } = await loadAccountApiTokens();
      const labelSelf = AccountApiTokenSelfResponseV1Schema.safeParse(await requestApiToken(
        `${ACCOUNT_API_TOKEN_SELF_HTTP_PATH_V1}?recipient=${ACCOUNT_API_TOKEN_EMBED_CHILD_LABEL_RECIPIENT_V1}`,
        'GET', undefined, options?.signal,
      ));
      if (!labelSelf.success) throw invalidApiTokenOutput();
      if (!('childLabelRecipient' in labelSelf.data)) throw unavailable();
      const { accountId, childLabelRecipient } = labelSelf.data;
      const [{ decodeBase64 }, { sealAccountRecipientDataKey }] = await Promise.all([
        import('@happier-dev/protocol/crypto/base64'),
        import('@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1'),
      ]);
      const randomBytes = (length: number) => globalThis.crypto.getRandomValues(new Uint8Array(length));
      const dataKey = randomBytes(32);
      try {
        const { recipientAccountId, encryptedDataKey, recipientContentPublicKeyFingerprint } = await sealAccountRecipientDataKey({
          purpose: 'private-label', dataKey, randomBytes,
          recipient: { kind: 'other', recipient: {
            recipientAccountId: accountId,
            publicKey: decodeBase64(childLabelRecipient.publicKey, 'base64'),
            bindingFingerprint: childLabelRecipient.bindingFingerprint,
          } },
        });
        label = sealPrivateLabelV1({
          mode: 'e2ee', value: parsedInput.label, binding, dataKey, randomBytes,
          recipients: [{
            accountId: recipientAccountId,
            envelope: { encryptedDataKey, recipientContentPublicKeyFingerprint },
          }],
        });
      } finally {
        dataKey.fill(0);
      }
    }
    const create = async (sessionKeys?: AccountApiTokenChildCreateRequestV1['sessionKeys']) => {
      const result = AccountApiTokensCreateActionOutputV1Schema.safeParse(await requestApiToken(
        ACCOUNT_API_TOKEN_CHILDREN_CREATE_HTTP_PATH_V1, 'POST', { ...parsedInput, label, tokenId, ...(sessionKeys?.length ? { sessionKeys } : {}) }, options?.signal,
      ));
      if (!result.success || result.data.apiToken.tokenId !== tokenId) throw invalidApiTokenOutput();
      return result.data;
    };
    if (!signChild) return await create();
    // The new token carries its own secret and what this one signed, so its calls can be proven like this one's.
    const { grant, expiresAt } = parsedInput;
    const signed = await signChild({ tokenId, grant, expiresAt, receivesSessionKeys: true });
    try {
      const created = await create(await sealNamedSessionKeys(tokenId, signed.recipientPublicKey!, grant, options?.signal));
      const [{ formatAccountApiTokenCredentialV1 }, { encodeBase64 }] = await Promise.all([
        loadAccountApiTokens(), import('@happier-dev/protocol/crypto/base64'),
      ]);
      const { serverIdentityId, accountId, contentPublicKey } = credential.encryption!.pins;
      return { ...created, token: formatAccountApiTokenCredentialV1({ bearer: created.token,
        wrappingSecret: encodeBase64(signed.secret, 'base64url'), serverIdentityId, accountId, contentPublicKey,
        permissionPublicKey: signed.permissionPublicKey, childStatement: signed.statement }) };
    } finally {
      signed.secret.fill(0);
    }
  };
  /** Hands the child the key of each encrypted Session its rules name and let it read. */
  const sealNamedSessionKeys = async (embedTokenId: string, recipientPublicKey: string,
    grant: AccountApiTokenChildCreateRequestV1['grant'], signal?: AbortSignal) => {
    const [{ evaluateApiTokenGrantV1 }, { sealSessionEmbedRecipientEnvelopeV1 }] = await Promise.all([
      loadApiTokenGrantModule(),
      import('@happier-dev/protocol/sessions/encryption/prepareSessionDataKeyEnvelopeItemV1'),
    ]);
    const { serverIdentityId, accountId } = credential.encryption!.pins;
    const sessionKeys: NonNullable<AccountApiTokenChildCreateRequestV1['sessionKeys']> = [];
    for (const sessionId of new Set(grant.targets?.sessions)) {
      if (!evaluateApiTokenGrantV1({ grant, actionId: 'session.transcript.get', target: { kind: 'session', sessionId } }).ok) continue;
      const sessionDataKey = await readLimitedTokenSessionKey(sessionId, signal);
      if (!sessionDataKey) continue;
      try {
        const { encryptedDataKey } = await sealSessionEmbedRecipientEnvelopeV1({ embedTokenId, recipientPublicKey, serverIdentityId, accountId, sessionId,
          sessionDataKey, randomBytes: length => globalThis.crypto.getRandomValues(new Uint8Array(length)) });
        sessionKeys.push({ sessionId, encryptedDataKey });
      } finally {
        sessionDataKey.fill(0);
      }
    }
    return sessionKeys;
  };
  const apiTokens = Object.freeze({
    async createChild(input, options) {
      return await createChildToken(input, options === undefined ? undefined : { signal: options.signal });
    },
    async revokeChild(tokenId, options) {
      const {
        ACCOUNT_API_TOKEN_CHILDREN_REVOKE_HTTP_PATH_V1,
        AccountApiTokenChildRevokeRequestV1Schema,
        AccountApiTokensRevokeActionOutputV1Schema,
      } = await loadAccountApiTokens();
      const input = AccountApiTokenChildRevokeRequestV1Schema.parse({ tokenId });
      const result = AccountApiTokensRevokeActionOutputV1Schema.safeParse(await requestApiToken(
        ACCOUNT_API_TOKEN_CHILDREN_REVOKE_HTTP_PATH_V1, 'POST', input, options?.signal,
      ));
      if (!result.success) throw invalidApiTokenOutput();
      return result.data;
    },
    async self(options) {
      const { ACCOUNT_API_TOKEN_SELF_HTTP_PATH_V1, AccountApiTokenSelfV1Schema } = await loadAccountApiTokens();
      const result = AccountApiTokenSelfV1Schema.safeParse(await requestApiToken(
        ACCOUNT_API_TOKEN_SELF_HTTP_PATH_V1, 'GET', undefined, options?.signal,
      ));
      if (!result.success) throw invalidApiTokenOutput();
      return result.data;
    },
  } satisfies HappierApiTokens);

  let accountEncryptionModePromise: Promise<'plain' | 'e2ee'> | undefined;
  const readAccountEncryptionMode = async (signal?: AbortSignal): Promise<'plain' | 'e2ee' | null> => {
    accountEncryptionModePromise ??= apiTokens.self(signal ? { signal } : undefined)
      .then((self) => self.accountEncryptionMode);
    try {
      return await accountEncryptionModePromise;
    } catch (error) {
      accountEncryptionModePromise = undefined;
      if (error instanceof HappierClientClosedError || signal?.aborted) throw error;
      return null;
    }
  };

  const shouldInvalidateMachineMaterial = (error: unknown): boolean => (
    error instanceof HappierTransportError && (
      error.code === 'invalid_encrypted_envelope'
      || error.code === 'encrypted_action_unsupported'
      || error.code === 'target_unavailable'
      || error.status === 401
      || error.status === 403
      || error.status === 409
    )
  );

  const executeRequest = async <K extends PublicActionId>(
    actionId: K,
    input: PublicActionInputById[K],
    options: ActionExecutionOptions = {},
    allowAfterClose = false,
    preserveDeferredApproval = true,
    resolvedRequestId?: string,
  ): Promise<PublicActionExecutionResult<K>> => {
    if (lifecycle.isClosed() && !allowAfterClose) throw new HappierClientClosedError(options.requestId);
    options.signal?.throwIfAborted();
    let loadedActionSpec: ActionSpec | undefined;
    let actionSpecResolved = false;
    let actionSpecPromise: Promise<ActionSpec | undefined> | undefined;
    const ensureActionSpec = (): Promise<ActionSpec | undefined> => {
      if (actionSpecResolved) return Promise.resolve(loadedActionSpec);
      actionSpecPromise ??= loadSdkActionSpec(actionId).then((spec) => {
        loadedActionSpec = spec;
        actionSpecResolved = true;
        return spec;
      });
      return actionSpecPromise;
    };
    const sessionListInput = actionId === 'session.list'
      ? (await loadSessionReadsModule()).SessionListActionInputV1Schema.parse(input)
      : undefined;
    // Only inspected structurally, parsed and serialized. Assigning instead of `??` keeps the compiler from
    // building the union of every Action's input (TS2590).
    let requestInput: unknown = input;
    if (sessionListInput !== undefined) requestInput = sessionListInput;
    const idempotencyKey = actionId === 'workflow.trigger.run_now'
      ? (await loadExternalActionApi()).projectExternalActionRunNowIdempotencyKeyV1(actionId, requestInput)
      : undefined;
    const requiresSessionListQueryProof = sessionListInput?.query !== undefined;
    const requestId = resolvedRequestId ?? resolveActionRequestId(
      options.requestId,
      credential.encryption !== undefined || MUTATING_PUBLIC_ACTION_IDS.has(actionId),
    );
    const requiresReplySupport = requestInput !== null && typeof requestInput === 'object'
      && 'reply' in requestInput && requestInput.reply !== undefined && requestInput.reply !== 'none';
    const requiresStructuredInputSupport = requestInput !== null && typeof requestInput === 'object'
      && 'structuredInput' in requestInput && requestInput.structuredInput !== undefined;
    if (actionId === 'session.message.send' && (requiresReplySupport || requiresStructuredInputSupport)) {
      const [sendSpec, { readCompleteActionSpecV1, supportsSessionMessageInputJsonSchema }] = await Promise.all([
        ensureActionSpec(),
        loadActionInputJsonSchemaValidation(),
      ]);
      const parsed = isPublicActionSpec(sendSpec)
        ? getPublicActionInputSchema(sendSpec).safeParse(requestInput)
        : { success: false as const };
      if (!parsed.success) throw new HappierActionError('invalid_parameters', 'Invalid Session message input.', undefined, requestId);
      // Discovery reaches the same endpoint and execution target as the send.
      // A predecessor passthrough schema accepting an unknown field proves no
      // support: its declared parser must reject an invalid value for that field.
      const definition = await readCompleteActionSpecV1({
        actionId: 'session.message.send', includeOutputSchema: false, signal: options.signal,
        read: async discoveryInput => await executeRequest('action.spec.get', discoveryInput,
          correspondenceOptions(options), allowAfterClose, false),
      });
      const supported = supportsSessionMessageInputJsonSchema(definition.inputSchema, parsed.data as Readonly<Record<string, unknown>>);
      if (!supported) throw new HappierActionError('unsupported', 'This endpoint does not support the requested Session message input.', undefined, requestId);
    }
    // Home executes a clear-input Home Action itself, for every Account: it goes untargeted and unsealed, since a
    // Session target would send it to a Machine the Session may no longer have. A Machine-bound client keeps its Machine.
    const executedAtHomeFromClearInput = async (): Promise<boolean> => {
      const actionSpec = await ensureActionSpec();
      if (actionSpec === undefined) return false;
      const parsedInput = actionSpec.executionPlacementForInput && isPublicActionSpec(actionSpec)
        ? getPublicActionInputSchema(actionSpec).safeParse(requestInput)
        : undefined;
      const executionPlacement = parsedInput?.success
        ? actionSpec.executionPlacementForInput?.(parsedInput.data, undefined, 'api')
        : actionSpec.executionPlacement;
      return executionPlacement === 'account' && (
        (await loadHomeDomainActionFamily()).isHomeClearInputActionSpecV1(actionSpec)
        || (actionSpec.id === 'usage.prices.get' && actionSpec.surfaces.api === true && actionSpec.sideEffectClass === 'read')
      );
    };
    const requestedTarget = defaultTarget === undefined && options.target !== undefined && await executedAtHomeFromClearInput()
      ? undefined
      : options.target ?? defaultTarget;
    // A limited token holds single Session keys. It addresses the Session itself, also through a Machine-bound client.
    const heldSession = credential.encryption?.getLimitedTokenCaller && requestedTarget?.kind === 'machine'
      ? (await import('@happier-dev/protocol/actions/externalActionTargetSelectors')).readExternalActionSessionSelectionV1(actionId, { ...requestInput as object })
      : undefined;
    const effectiveTarget = heldSession?.kind === 'exact' ? heldSession.target : requestedTarget;
    const transcriptAddress = actionId === EXTERNAL_SESSION_TRANSCRIPT_READ_AFTER_ACTION_ID
      ? (await loadExternalActionApi()).projectExternalSessionReadAfterAddressV1(actionId, requestInput, effectiveTarget)
      : undefined;
    if (transcriptAddress && !transcriptAddress.ok) {
      throw new HappierTransportError('A linked Cloud transcript requires a Session target.', {
        code: transcriptAddress.errorCode, requestId,
      });
    }
    const surfaceClaim = options.surface === 'mcp' ? { surface: options.surface } : {};
    const requestBody = {
      v: 1 as const,
      ...surfaceClaim,
      ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
      ...(requestId === undefined ? {} : { requestId }),
      ...(effectiveTarget === undefined ? {} : { target: effectiveTarget }),
      input: requestInput,
    };

    let protectedInvocation: (Readonly<{
      material: import('@happier-dev/protocol/actions/externalActionEncryption').ExternalActionEncryptionMaterialV2;
      binding: import('@happier-dev/protocol/actions/externalActionEncryption').ExternalActionEncryptionBindingV2;
      request: import('@happier-dev/protocol/actions/externalActionApi').ExternalActionRequestEnvelopeV2;
      authorization?: import('@happier-dev/protocol/actions/externalActionApi').ExternalActionExecutionAuthorizationV1;
    }>) | undefined;
    let invocationSecret: Uint8Array | undefined;
    let releaseMachineMaterial: (() => void) | undefined;
    let cachedMachineTargetKey: string | undefined;
    try {
      const encryption = credential.encryption;
      const target = encryption
        ? (effectiveTarget !== undefined && admittedExternalActionTargets.has(effectiveTarget)
          ? { success: true as const, data: effectiveTarget }
          : (await loadExternalActionApi()).ExternalActionTargetV1Schema.safeParse(effectiveTarget))
        : undefined;
      if (encryption && target && !target.success) {
        // Loaded only here: this module carries every Action id, and most calls name a target.
        const { isWorkflowRunSummaryActionIdV1 } = await import('@happier-dev/protocol/actions/actionIds');
        if (!isWorkflowRunSummaryActionIdV1(actionId) && !await executedAtHomeFromClearInput()) {
          throw new HappierTransportError('An encrypted Action requires an explicit target.', {
            code: 'target_required', requestId,
          });
        }
      }
      if (encryption && target?.success) {
        const getAccountMaterial = () => encryption.getMaterial(() => readEncryptionAccess(allowAfterClose));
        // A shared Machine uses its current recipient content key; a Plain
        // Machine selects the existing V1 envelope independently of Account mode.
        // A restricted Runner holds no Account material: a request sealed with
        // the Account key would be unreadable there. Its own Machine content key
        // is the one thing that opens it, and that key is reachable only through
        // the creator-signed published binding — so an unresolvable Runner target
        // fails closed rather than downgrading to Account-only sealing.
        // A Runner is named either by its Machine id or by the exact Session it
        // was activated for; the Session spelling is accepted only through the
        // Runner's activation-signed claim, verified by the same resolution. The
        // two id spaces stay distinguishable in the per-credential memo key.
        const runnerTargetKey = target.data.kind === 'machine'
          ? `machine:${target.data.machineId}`
          : `session:${target.data.sessionId}`;
        // The bootstrap projection is what names a Runner target. When an
        // endpoint does not serve it — a daemon-hosted Action API does not — the
        // released Account sealing stands: that request is still readable only by
        // an Account-material holder, so nothing is disclosed, and a Runner that
        // cannot open it fails closed exactly as it did before. What must never
        // happen is sealing a *known* Runner target with anything but that
        // Runner's verified content key, and that resolution throws instead.
        let material: ProtectedActionMaterial | undefined;
        let usingAccountMaterial = false;
        let usingLimitedToken = false;
        try {
          // Concurrent bootstrap waiters share the network read, not cancellation.
          // Immutable Runner selections and explicit owned active persistent E2EE
          // Machine selections are retained per credential and invalidated on error.
          const machineMaterialPromise = encryption.getMachineMaterial(runnerTargetKey, async () => {
            const [{ parseMachineBootstrapRows, resolveMachineProtectedActionMaterial }, rawRows] = await Promise.all([
              loadMachinesModule(),
              requestJson({
                path: 'v1/machines',
                method: 'GET',
                allowAfterClose,
              }).catch((error: unknown) => {
                throw isMachineBootstrapNotServed(error) ? MACHINE_BOOTSTRAP_UNAVAILABLE : error;
              }),
            ]);
            const rows = parseMachineBootstrapRows(rawRows);
            const resolveMaterial = (accountMaterial?: ProtectedActionMaterial) => resolveMachineProtectedActionMaterial({
              rows,
              target: target.data,
              homeServerIdentityId: encryption.pins.serverIdentityId,
              accountId: encryption.pins.accountId,
              // Only a credential carrying Account content keys has `encryption`.
              accountE2eeCustody: 'active',
              accountMaterial,
            });
            let resolution = await resolveMaterial();
            if (resolution.kind === 'account' || resolution.kind === 'needs_account_material') {
              if (encryption.getLimitedTokenCaller) return { kind: 'limited' };
              const accountMaterial = await getAccountMaterial();
              resolution = await resolveMaterial(accountMaterial);
              if (resolution.kind === 'account') {
                return {
                  kind: 'account',
                  material: accountMaterial,
                  ...(resolution.cacheable ? { cacheable: true } : {}),
                };
              }
            }
            if (resolution.kind === 'unavailable' || resolution.kind === 'needs_account_material') {
              throw new HappierTransportError('The target Machine published no usable encryption key.', {
                code: 'invalid_encrypted_envelope', requestId,
              });
            }
            return resolution;
          });
          try {
            const resolved = allowAfterClose ? await machineMaterialPromise : await waitForClientMaterial(
              machineMaterialPromise, combinedSignal(options.signal, lifecycle.controller.signal),
            );
            cachedMachineTargetKey = runnerTargetKey;
            releaseMachineMaterial = () => encryption.releaseMachineMaterial(resolved);
            material = 'material' in resolved ? resolved.material : undefined;
            usingLimitedToken = resolved.kind === 'limited';
            usingAccountMaterial = resolved.kind === 'account';
          } catch (error) {
            // A canceled waiter does not own the shared bootstrap's lifetime.
            // Release its material when that bootstrap settles, without canceling peers.
            void machineMaterialPromise.then(encryption.releaseMachineMaterial, () => undefined);
            throw error;
          }
        } catch (error) {
          if (error !== MACHINE_BOOTSTRAP_UNAVAILABLE) throw error;
          if (encryption.getLimitedTokenCaller) usingLimitedToken = true;
          else {
            usingAccountMaterial = true;
            const materialPromise = getAccountMaterial();
            material = allowAfterClose ? await materialPromise : await waitForClientMaterial(
              materialPromise, combinedSignal(options.signal, lifecycle.controller.signal),
            );
          }
        }
        const projectSpawnAdmission = async () => {
          if (actionId !== 'session.spawn_new' || target.data.kind !== 'machine') return undefined;
          const [{ projectApiTokenSessionSpawnAdmissionV1 }, { admitSessionSpawnNewTargetedAuthoringInputV2, SessionSpawnNewMachineActionInputV2Schema }] = await Promise.all([
            loadApiTokenGrantModule(),
            loadSessionSpawnNewInputV2Module(),
          ]);
          return projectApiTokenSessionSpawnAdmissionV1(admitSessionSpawnNewTargetedAuthoringInputV2(
            SessionSpawnNewMachineActionInputV2Schema.parse({ ...(typeof requestInput === 'object' && requestInput !== null ? requestInput : {}), executionTarget: {
              serverId: encryption.pins.serverIdentityId, machineId: target.data.machineId,
            } }),
          ));
        };
        if (usingLimitedToken && encryption.getLimitedTokenCaller) {
          const { data: address } = target;
          const [caller, actionSpec, { sealLimitedApiTokenRequestV1 }, sessionDataKey, sessionSpawnAdmission] = await Promise.all([
            encryption.getLimitedTokenCaller(() => readEncryptionAccess(allowAfterClose)),
            ensureActionSpec(),
            loadExternalActionEncryption(),
            address.kind === 'session' ? requireLimitedTokenSessionKey(address.sessionId, options.signal, allowAfterClose) : undefined,
            projectSpawnAdmission(),
          ]);
          const { proofSecretKey, ...statement } = caller;
          try {
            const binding = { serverIdentityId: encryption.pins.serverIdentityId, accountId: encryption.pins.accountId,
              credentialId: encryption.pins.tokenId, actionId, requestId: requestId!, target: address };
            const sealed = await sealLimitedApiTokenRequestV1({
              binding, input: requestInput, ...statement, proofSecretKey,
              projectMachineRuntimeDemand: (candidate, input, candidateTarget) => candidate === actionId
                ? projectActionSpecMachineRuntimeDemand(actionSpec, input, candidateTarget) : undefined,
              ...(sessionDataKey ? { sessionDataKey } : {}),
              ...(sessionSpawnAdmission ? { sessionSpawnAdmission } : {}),
              nowMs: Date.now(),
              randomBytes: (length) => globalThis.crypto.getRandomValues(new Uint8Array(length)),
            });
            if (!sealed) throw new HappierTransportError(API_TOKEN_COMPUTER_NOT_INCLUDED_REFUSAL, { code: 'client_required', requestId });
            if (sealed.material.type === 'contentRoot') invocationSecret = sealed.material.contentRoot;
            protectedInvocation = { material: sealed.material, binding, request: { ...sealed.envelope, ...surfaceClaim } };
          } finally {
            proofSecretKey.fill(0);
            sessionDataKey?.fill(0);
          }
        }
        if (material) {
          const [actionSpec, { sealExternalActionRequestV2 }] = await Promise.all([
            ensureActionSpec(),
            loadExternalActionEncryption(),
          ]);
          const binding = { serverIdentityId: encryption.pins.serverIdentityId,
            accountId: encryption.pins.accountId, credentialId: encryption.pins.tokenId,
            actionId, requestId: requestId!, target: target.data };
          let writePolicy: Parameters<typeof sealExternalActionRequestV2>[0]['writePolicy'] = 'invocation';
          if (usingAccountMaterial) {
            const { contentRoot } = material;
            const contentRefusal = () => new HappierTransportError(API_TOKEN_ENCRYPTED_CONTENT_REFUSAL, {
              code: 're_link_required', requestId,
            });
            const [{ AccountEncryptionCurrentnessResponseSchema }, { admitAccountWritePolicy },
              fingerprint, witness] = await Promise.all([
              loadAccountEncryptionMode(),
              loadAccountScopedCipher(),
              encryption.rotatedContentKeyFingerprint(),
              requestJson({ path: 'v1/account/encryption/currentness', method: 'GET', signal: options.signal,
                requestId, allowAfterClose }).then(value => ({ kind: 'currentness' as const, value }), (error: unknown) => {
                if (isMachineBootstrapNotServed(error)) return { kind: 'predecessor' as const };
                // Home withholds this read from a limited token, which never holds the current root.
                if (!contentRoot && error instanceof HappierTransportError && error.code === 'present_user_required') throw contentRefusal();
                throw error;
              }),
            ]);
            const currentness = witness.kind === 'currentness' ? AccountEncryptionCurrentnessResponseSchema.safeParse(witness.value) : null;
            if (currentness && (!currentness.success || currentness.data.mode !== 'e2ee')) {
              throw new HappierTransportError('The Home returned invalid Account write currentness.', {
                code: 'invalid_encrypted_envelope', requestId,
              });
            }
            writePolicy = admitAccountWritePolicy({
              mode: 'e2ee', accountScopedWriteV2At: currentness?.data.accountScopedWriteV2At ?? null,
            });
            const rotatedFingerprint = currentness?.data.rotatedContentKeyFingerprint;
            // Home admits the initial X-Wing pin when it serves the token wrapper.
            // Only a recovery rotation adds a separate fingerprint to currentness.
            const hasInitialEnrollment = currentness?.data.pqEnrollmentAvailable === true
              && rotatedFingerprint === undefined;
            if ((!hasInitialEnrollment && rotatedFingerprint !== fingerprint)
                || writePolicy.writeRule === 'current' && !contentRoot) {
              throw contentRefusal();
            }
          }
          if (usingAccountMaterial && material.contentRoot && writePolicy !== 'invocation' && writePolicy.writeRule === 'current'
              && target.data.kind === 'session'
              && (await import('@happier-dev/protocol/actions/externalActionBindingAuthority')).isApiTokenSessionInputTargetV1(actionId, target.data)) {
            const [
              { bindExternalActionExecutionAuthorizationHttpPathV1, ExternalActionTokenSessionInvocationRecipientV1Schema },
              { isExternalActionAuthorizationBoundToEnvelope },
            ] = await Promise.all([
              loadExternalActionApi(),
              import('@happier-dev/protocol/actions/externalActionExecutionAuthorization'),
            ]);
            const randomBytes = (length: number) => globalThis.crypto.getRandomValues(new Uint8Array(length));
            invocationSecret = randomBytes(32);
            const invocationMaterial = { type: 'contentRoot' as const, contentRoot: invocationSecret };
            const request = { ...sealExternalActionRequestV2({
              projectMachineRuntimeDemand: (candidate, input, address) => candidate === actionId
                ? projectActionSpecMachineRuntimeDemand(actionSpec, input, address) : undefined,
              binding, input: requestInput, material: invocationMaterial, writePolicy, randomBytes,
            }), ...surfaceClaim };
            const projected = await requestJson({
              path: bindExternalActionExecutionAuthorizationHttpPathV1(actionId).slice(1), method: 'POST',
              body: JSON.stringify({ v: 1, recipient: 'session', envelope: request }),
              requestId, allowAfterClose, signal: options.signal, protectedResponse: true,
            }).then(value => ExternalActionTokenSessionInvocationRecipientV1Schema.safeParse(value),
              (error: unknown) => {
                if (error instanceof HappierTransportError && !error.code && isMachineBootstrapNotServed(error)) return undefined;
                if (error instanceof HappierTransportError && error.status === 400 && error.code === 'invalid_envelope'
                    && !error.details && !error.failureCause) return undefined;
                throw error;
              });
            if (projected && !projected.success) {
              throw new HappierTransportError('The Home returned an invalid installation selection.', {
                code: 'invalid_encrypted_envelope', requestId,
              });
            }
            if (projected?.data.kind === 'installation') {
              const recipient = projected.data;
              const selected = recipient.authorization.binding;
              if ('authentication' in selected || selected.credentialId !== binding.credentialId
                  || selected.serverIdentityId !== binding.serverIdentityId || selected.accountId !== binding.accountId
                  || !isExternalActionAuthorizationBoundToEnvelope(selected, { actionId, machineId: selected.machineId, envelope: request })) {
                throw new HappierTransportError('The Home returned an invalid installation selection.', {
                  code: 'invalid_encrypted_envelope', requestId,
                });
              }
              const [{ readExecutorKeyPinFromMachineContentV1, sealExternalActionApiTokenInvocationV1 },
                { StoredMachinePublishedMetadataV1Schema }, { createSessionContentEncryption, openSessionDataKey, openSharedMachineDataKey },
                { readAuthorizationRecipientV1 }] = await Promise.all([
                import('@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1'),
                import('@happier-dev/protocol/machines/machinePublishedContentV1'),
                import('./live/openSessionDataKey.js'),
                import('@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1'),
              ]);
              const installation = await readAuthorizationRecipientV1(recipient.authorization);
              if (!installation) {
                throw new HappierTransportError('The Home returned an invalid installation selection.', {
                  code: 'invalid_encrypted_envelope', requestId,
                });
              }
              const machineKey = recipient.machineDataEncryptionKey && recipient.machineMetadata
                ? await openSharedMachineDataKey(recipient.machineDataEncryptionKey, material.contentRoot, options.signal) : null;
              let sessionDataKey: Uint8Array | undefined;
              try {
                const metadata = machineKey && recipient.machineMetadata
                  ? StoredMachinePublishedMetadataV1Schema.safeParse(await createSessionContentEncryption(machineKey).decryptRaw(recipient.machineMetadata))
                  : undefined;
                const executorKeyPin = readExecutorKeyPinFromMachineContentV1({
                  machineId: selected.machineId, contentMode: 'e2ee',
                  installationPublicKey: metadata?.success ? metadata.data.installationPublicKey : null,
                }) ?? null;
                if (executorKeyPin && recipient.sessionDataEncryptionKey) {
                  sessionDataKey = await openSessionDataKey(recipient.sessionDataEncryptionKey, material, options.signal).catch(error => {
                    options.signal?.throwIfAborted();
                    if (error instanceof HappierTransportError && error.code === 'session_content_locked') return undefined;
                    throw error;
                  });
                }
                const authorization = sealExternalActionApiTokenInvocationV1({
                  authorization: recipient.authorization, executorKeyPin,
                  ...installation,
                  invocationSecret, ...(sessionDataKey ? { sessionDataKey } : {}), randomBytes,
                });
                protectedInvocation = { material: invocationMaterial, binding, request, authorization };
              } finally {
                machineKey?.fill(0);
                sessionDataKey?.fill(0);
              }
            }
          }
          if (!protectedInvocation) {
            try {
              const sessionSpawnAdmission = await projectSpawnAdmission();
              const contentDemand = readActionSpecRequesterAccountContentDemand(actionSpec, requestInput, target.data);
              const apiTokenContentAccess = allowsApiTokenContentDelegation(contentDemand, usingAccountMaterial)
                ? encryption.apiTokenContentAccess(usingAccountMaterial && writePolicy !== 'invocation' && writePolicy.writeRule === 'current')
                : null;
              const sealedRequest = sealExternalActionRequestV2({
                projectMachineRuntimeDemand: (reqActionId, reqInput, reqTarget) => (
                  reqActionId === actionId
                    ? projectActionSpecMachineRuntimeDemand(actionSpec, reqInput, reqTarget)
                    : undefined
                ),
                binding, input: requestInput, material, writePolicy,
                ...(apiTokenContentAccess ? { apiTokenContentAccess } : {}),
                ...(sessionSpawnAdmission ? { sessionSpawnAdmission } : {}),
                randomBytes: (length) => globalThis.crypto.getRandomValues(new Uint8Array(length)),
              });
              protectedInvocation = { material, binding, request: { ...sealedRequest, ...surfaceClaim } };
            } catch {
              throw new HappierTransportError('The encrypted Action request could not be prepared.', {
                code: 'invalid_encrypted_envelope', requestId,
              });
            }
          }
        }
      }
      // Overlap cold response-parser and ActionSpec family loading with the HTTP round-trip.
      if (!protectedInvocation) {
        void loadExternalActionApi().catch(() => undefined);
        void ensureActionSpec().catch(() => undefined);
      }
      const envelope = protectedInvocation?.request ?? requestBody;
      // The Home sees the linked Session, but the native source is private Action input.
      // Carry its selected receiver in the existing linked-Session request wrapper.
      const linkedTranscript = transcriptAddress?.sessionTarget
        ? (await loadExternalSessionDaemonRpc()).ExternalSessionTranscriptReadAfterRequestSchema.safeParse(requestInput)
        : undefined;
      const authorization = protectedInvocation?.authorization;
      const transportBody = authorization
        ? { v: 1, machineId: authorization.binding.machineId, envelope, executionAuthorization: authorization }
        : linkedTranscript?.success ? { v: 1, machineId: linkedTranscript.data.machineId, envelope } : envelope;
      let body: unknown;
      try {
        body = await requestJson({
          path: `v1/actions/${encodeURIComponent(actionId)}`,
          method: 'POST',
          body: JSON.stringify(transportBody),
          requestId,
          signal: options.signal,
          allowAfterClose,
          protectedResponse: protectedInvocation !== undefined,
        });
      } catch (error) {
        if (cachedMachineTargetKey && credential.encryption && shouldInvalidateMachineMaterial(error)) {
          credential.encryption.invalidateMachineMaterial(cachedMachineTargetKey);
        }
        if (actionId === 'session.spawn_new' && resolvedRequestId !== undefined
          && options.signal?.aborted && error === options.signal.reason) {
          throw new HappierTransportError('Waiting for Session creation was cancelled.', { requestId, cause: error });
        }
        throw error;
      }
      const openedExecution = protectedInvocation
        ? (await loadExternalActionEncryption()).openExternalActionResponseV2({ ...protectedInvocation, envelope: body }) : undefined;
      const externalActionResponse = protectedInvocation
        ? (openedExecution ? { actionId, requestId, execution: openedExecution } : null)
        : (await loadExternalActionApi()).parseExternalActionResponseEnvelopeV1(body);
      if (
        !externalActionResponse
        || externalActionResponse.actionId !== actionId
        || externalActionResponse.requestId !== requestId
      ) {
        if (protectedInvocation && cachedMachineTargetKey && credential.encryption) {
          credential.encryption.invalidateMachineMaterial(cachedMachineTargetKey);
        }
        throw new HappierTransportError('The Happier Action API returned an invalid response envelope.', {
          ...(protectedInvocation ? { code: 'invalid_encrypted_envelope' } : { details: body }),
          requestId,
        });
      }
      if (!externalActionResponse.execution.ok) {
        const failure = new HappierActionError(
          externalActionResponse.execution.errorCode,
          externalActionResponse.execution.error,
          externalActionResponse.execution.details,
          requestId,
        );
        failure.cause = { ...externalActionResponse.execution, requestId };
        throw failure;
      }
      const deferredApproval = await parseDeferredApprovalRequest(
        externalActionResponse.execution.result,
        actionId,
        requestId,
      );
      if (preserveDeferredApproval === false && deferredApproval !== null) {
        throw new HappierActionError(
          'approval_required',
          `The ${actionId} Action requires user approval before it can execute.`,
          deferredApproval,
          requestId,
        );
      }
      if (deferredApproval === null && actionId === 'session.list' && requiresSessionListQueryProof) {
        const { parseSessionListQueryActionResultV1, SESSION_LIST_QUERY_UPDATE_REQUIRED_ERROR_CODE } = await loadSessionListQueryActionModule();
        if (!parseSessionListQueryActionResultV1(externalActionResponse.execution.result)) {
          throw new HappierActionError(
            SESSION_LIST_QUERY_UPDATE_REQUIRED_ERROR_CODE,
            SESSION_LIST_QUERY_UPDATE_REQUIRED_ERROR_CODE,
            undefined,
            requestId,
          );
        }
      }
      if (deferredApproval !== null) return deferredApproval as PublicActionExecutionResult<K>;
      // A typed public result is a Protocol contract, not a transport promise.
      // The declared output schema — the same one the executing daemon settles
      // its result through — is what makes the returned value that type, so a
      // response that does not satisfy it fails closed instead of being cast.
      const actionSpec = await ensureActionSpec();
      const outputSchema = isPublicActionSpec(actionSpec) ? getPublicActionOutputSchema(actionSpec) : undefined;
      let output = outputSchema
        ? outputSchema.safeParse(externalActionResponse.execution.result)
        : { success: false as const };
      if (!output.success && outputSchema && actionId.startsWith('machines.pools.')) {
        const [
          { isMachinePoolActionIdV1, MachinePoolWireOutputSchemasV1, openMachinePoolActionOutputV1 },
          { MachinePoolViewV1Schema },
          { openPrivateLabelV1 },
        ] = await loadMachinePoolOutputModules();
        if (isMachinePoolActionIdV1(actionId)) {
          const wire = MachinePoolWireOutputSchemasV1[actionId].safeParse(externalActionResponse.execution.result);
          if (wire.success && ('pool' in wire.data || 'pools' in wire.data)) {
            const views = 'pools' in wire.data ? wire.data.pools : [wire.data];
            const needsAccountMode = views.some((view) => view.pool.audience?.kind !== 'team');
            const accountEncryptionMode = needsAccountMode ? await readAccountEncryptionMode(options?.signal) : null;
            let encryptedUnavailable = false;
            const opened = await openMachinePoolActionOutputV1(wire.data, (view) => {
              const openField = (field: 'name' | 'description', projection: typeof view.pool.name): string | null => {
                if (projection.kind !== 'available') return null;
                if (projection.label.content.t === 'encrypted') {
                  encryptedUnavailable = true;
                  return null;
                }
                const readPolicy = view.pool.audience?.kind === 'team'
                  ? { kind: 'team-resource' as const }
                  : accountEncryptionMode === null
                    ? null
                    : { kind: 'account-owned' as const, contentEncryptionMode: accountEncryptionMode };
                if (readPolicy === null) return null;
                return openPrivateLabelV1({
                  binding: { entity: 'machine_pool', field, id: view.pool.id },
                  label: projection.label,
                  readPolicy,
                });
              };
              const name = openField('name', view.pool.name);
              const description = view.pool.description === null ? null : openField('description', view.pool.description);
              if (name === null || (view.pool.description !== null && description === null)) return null;
              const parsedView = MachinePoolViewV1Schema.safeParse({
                ...view,
                pool: { ...view.pool, name, description },
              });
              return parsedView.success ? parsedView.data : null;
            });
            if (opened === null) {
              throw new HappierActionError(
                encryptedUnavailable ? 'e2ee_machine_required' : 'private_label_unavailable',
                encryptedUnavailable
                  ? `The ${actionId} Action returned encrypted Machine Pool labels that cannot be opened without E2EE key material.`
                  : `The ${actionId} Action returned Machine Pool labels that could not be opened.`,
                undefined,
                requestId,
              );
            }
            output = outputSchema.safeParse(opened);
          }
        }
      }
      if (!output.success) {
        // Protected clients expose only the bounded error vocabulary, never the
        // response content that failed to parse.
        throw new HappierTransportError(`The ${actionId} Action returned an invalid result.`, {
          code: 'invalid_action_output',
          requestId,
          ...(credential.encryption ? {} : { details: externalActionResponse.execution.result }),
        });
      }
      return output.data as PublicActionExecutionResult<K>;
    } finally {
      invocationSecret?.fill(0);
      releaseMachineMaterial?.();
    }
  };
  const rawExecute: RawActionExecute = (actionId, input, options) => executeRequest(actionId, input, options);
  const executeCompletedRequest = async <K extends PublicActionId>(
    actionId: K,
    input: PublicActionInputById[K],
    options?: ActionExecutionOptions,
  ): Promise<PublicActionResultById[K]> => {
    return await executeRequest(actionId, input, options, false, false) as PublicActionResultById[K];
  };
  const execute: ActionExecute = executeCompletedRequest;
  const spawnSession = async (
    input: PublicActionInputById['session.spawn_new'],
    options: ActionExecutionOptions = {},
  ): Promise<Readonly<{ result: PublicActionResultById['session.spawn_new']; requestId: string }>> => {
    const requestId = resolveActionRequestId(options.requestId, true);
    const result = await executeRequest('session.spawn_new', input, options, false, false, requestId);
    return { result: result as PublicActionResultById['session.spawn_new'], requestId };
  };
  const createExecutionRuns = <TOptions extends ActionExecutionOptions>(params: Readonly<{
    execute: ActionExecute;
    cancel: (
      input: PublicActionInputById['execution.run.stream.cancel'],
      options: Readonly<Pick<ActionExecutionOptions, 'target'>>,
    ) => Promise<void>;
    sessionTarget?: (sessionId: string) => ActionTarget;
  }>): HappierExecutionRuns<TOptions> => Object.freeze({
    startStream: async (input, options) => {
      const sessionId = typeof input.sessionId === 'string'
        ? requireSessionId(input.sessionId) : undefined;
      const scope = sessionId === undefined ? {} : { sessionId };
      const target = options?.target ?? (sessionId === undefined ? undefined : params.sessionTarget?.(sessionId));
      const routing = target === undefined ? {} : { target };
      const effectiveOptions = target === undefined ? options : { ...(options ?? {}), target };
      return await startExecutionRunStream({
        runId: input.runId,
        start: () => params.execute('execution.run.stream.start', input, effectiveOptions),
        read: (readInput, signal) => params.execute('execution.run.stream.read', {
          ...scope,
          ...readInput,
        }, { ...routing, signal }),
        cancel: async (cancelInput) => {
          await params.cancel({ ...scope, ...cancelInput }, routing);
        },
        closeSignal: lifecycle.controller.signal,
        registerCloseCleanup: lifecycle.registerCloseCleanup,
        signal: options?.signal,
      });
    },
  });

  const createFollowTranscript = (
    transcriptExecute: ActionExecute,
    targetForSession: (sessionId: string) => ActionTarget,
  ) => (sessionId: string, options?: FollowTranscriptOptions) => {
    const id = requireSessionId(sessionId);
    const target = targetForSession(id);
    const scopedExecute: ActionExecute = (actionId, input, executeOptions) => transcriptExecute(
      actionId,
      input,
      executeOptions?.target === undefined ? { ...(executeOptions ?? {}), target } : executeOptions,
    );
    return createTranscriptIterable({
      execute: scopedExecute,
      release: async (input) => {
        await executeRequest('transcript.unfollow', input, { target }, true);
      },
      sessionId: id,
      closeSignal: lifecycle.controller.signal,
      registerCloseCleanup: lifecycle.registerCloseCleanup,
      options,
    });
  };
  const machines = Object.freeze({
    async list(options: MachineListOptions = {}) {
      const [{ parseMachineListResponse }, response] = await Promise.all([
        loadMachinesModule(),
        requestJson({
          path: 'v1/machines',
          method: 'GET',
          signal: options.signal,
        }),
      ]);
      return parseMachineListResponse(response);
    },
  });
  /** The copy sealed to this limited token, for a Session it started or was given. A plain Session has none. */
  const readLimitedTokenSessionKey = async (sessionId: string, signal?: AbortSignal, allowAfterClose = false): Promise<Uint8Array | null> => {
    const [{ openEmbedSessionDataKey }, { V2SessionByIdResponseSchema }, recipient, value] = await Promise.all([
      loadOpenSessionDataKeyModule(),
      import('@happier-dev/protocol/sessions/control/contract'),
      credential.encryption?.getEmbedSessionRecipient(() => readEncryptionAccess(allowAfterClose)),
      requestJson({ path: `v2/sessions/${encodeURIComponent(sessionId)}`, method: 'GET', signal, readEmbedRecipient: true, allowAfterClose }),
    ]);
    const parsed = V2SessionByIdResponseSchema.safeParse(value);
    if (!recipient || !parsed.success || parsed.data.session.id !== sessionId) {
      throw new HappierTransportError(API_TOKEN_ENCRYPTED_CONTENT_REFUSAL, { code: 'session_content_locked' });
    }
    const { encryptionMode, dataEncryptionKey } = parsed.data.session;
    if (encryptionMode === 'plain' && dataEncryptionKey === null) return null;
    return openEmbedSessionDataKey(dataEncryptionKey, { ...recipient, sessionId }, signal);
  };
  const requireLimitedTokenSessionKey = async (...input: Parameters<typeof readLimitedTokenSessionKey>): Promise<Uint8Array> => {
    const key = await readLimitedTokenSessionKey(...input);
    if (!key) throw new HappierTransportError(API_TOKEN_ENCRYPTED_CONTENT_REFUSAL, { code: 'session_content_locked' });
    return key;
  };
  const createLiveSession = (liveExecute: ActionExecute, targetForSession: (sessionId: string) => ActionTarget) =>
    (sessionId: string, options?: HappierSessionLiveOptions) => {
      const id = requireSessionId(sessionId);
      const target = targetForSession(id);
      const scopedExecute: ActionExecute = (actionId, input, executionOptions) => liveExecute(actionId, input, {
        ...executionOptions, target,
      });
      return loadSessionControllerModule().then(({ createSessionController }) => createSessionController({
        endpoint: `${endpoint.origin}${endpoint.pathname}`, token: credential.bearer, sessionId: id,
        socketOptions: lifecycle.socketOptions,
        hasContentCredential: credential.encryption !== undefined,
        read: (path, signal) => requestJson({ path: path.replace(/^\//u, ''), method: 'GET', signal }),
        execute: scopedExecute,
        release: async (leaseId) => { await executeRequest('transcript.unfollow', { sessionId: id, leaseId }, { target }, true); },
        openContent: async (session, signal) => {
          if (session.encryptionMode === 'plain') {
            const { admitReportedSessionMode, refuseUnverifiedPlain } = await loadHomeReportedPlainModule();
            // The SDK keeps no Session mode record, so the row's own envelope is the witness, as in the CLI.
            refuseUnverifiedPlain(() => admitReportedSessionMode({ reported: 'plain',
              dataEncryptionKey: session.dataEncryptionKey, admittedE2ee: false }));
            return { context: { mode: 'plain' }, dispose: () => undefined };
          }
          if (!credential.encryption) throw new HappierTransportError(API_TOKEN_ENCRYPTED_CONTENT_REFUSAL, { code: 'session_content_locked' });
          if (credential.encryption.getLimitedTokenCaller) {
            const [{ createSessionContentEncryption }, key] = await Promise.all([
              loadOpenSessionDataKeyModule(), requireLimitedTokenSessionKey(id, signal),
            ]);
            return { context: { mode: 'e2ee', encryption: createSessionContentEncryption(key) }, dispose: () => key.fill(0) };
          }
          const [{ createSessionContentEncryption, openSessionDataKey }, material] = await Promise.all([
            loadOpenSessionDataKeyModule(),
            waitForClientMaterial(credential.encryption.getMaterial(readEncryptionAccess), signal),
          ]);
          signal.throwIfAborted();
          const key = await openSessionDataKey(session.dataEncryptionKey, material, signal);
          return { context: { mode: 'e2ee', encryption: createSessionContentEncryption(key) }, dispose: () => key.fill(0) };
        },
        closeSignal: lifecycle.controller.signal, registerCloseCleanup: lifecycle.registerCloseCleanup, options,
      }));
    };
  const machine = (machineId: string) => createClient(endpoint, credential, lifecycle, {
    kind: 'machine',
    machineId: requireMachineId(machineId),
  });
  if (defaultTarget !== undefined) {
    let validatedBareTarget: MachineActionTarget | undefined;
    let bareTargetPromise: Promise<MachineActionTarget> | undefined;
    const getBareTarget = (): Promise<MachineActionTarget> => {
      if (validatedBareTarget !== undefined) return Promise.resolve(validatedBareTarget);
      bareTargetPromise ??= (async () => {
        const { ExternalActionTargetV1Schema } = await loadExternalActionApi();
        const parsedTarget = ExternalActionTargetV1Schema.safeParse({
          kind: 'machine',
          machineId: defaultTarget.machineId,
        });
        if (!parsedTarget.success || parsedTarget.data.kind !== 'machine') {
          bareTargetPromise = undefined;
          throw new HappierTransportError(
            'A machine-bound Happier client cannot execute an Action against a project on a different Machine.',
            { code: 'machine_target_conflict', details: { requestedProject: undefined, boundTarget: defaultTarget } },
          );
        }
        validatedBareTarget = Object.freeze(parsedTarget.data);
        admittedExternalActionTargets.add(validatedBareTarget);
        return validatedBareTarget;
      })();
      return bareTargetPromise;
    };
    const machineRawExecute: RawActionExecute = async (actionId, input, options) => {
      return await executeRequest(
        actionId,
        input,
        await bindMachineActionExecutionOptions(options, defaultTarget, getBareTarget),
      );
    };
    const machineExecute: ActionExecute = async <K extends PublicActionId>(
      actionId: K,
      input: PublicActionInputById[K],
      options?: ActionExecutionOptions,
    ): Promise<PublicActionResultById[K]> => {
      return await executeRequest(
        actionId,
        input,
        await bindMachineActionExecutionOptions(options, defaultTarget, getBareTarget),
        false,
        false,
      ) as PublicActionResultById[K];
    };
    const sessions = createMachineSessions({
      execute: machineExecute,
      followTranscript: createFollowTranscript(machineExecute, () => defaultTarget),
      live: createLiveSession(machineExecute, () => defaultTarget),
      requireSessionId,
      spawn: async (input, options) => spawnSession(
        input, await bindMachineActionExecutionOptions(options, defaultTarget, getBareTarget),
      ),
    });
    const runs = createExecutionRuns<HappierMachineActionExecutionOptions>({
      execute: machineExecute,
      cancel: async (input) => {
        await executeRequest('execution.run.stream.cancel', input, { target: defaultTarget }, true);
      },
    });
    let cachedMachineActions: HappierMachineActions | undefined;
    return Object.freeze({
      get actions() {
        return (cachedMachineActions ??= createMachineActions(machineRawExecute));
      },
      apiTokens,
      machines,
      sessions,
      runs,
      machine,
      close: lifecycle.close,
    });
  }

  const sessionTarget = (sessionId: string): ActionTarget => ({ kind: 'session', sessionId });
  const followTranscript = createFollowTranscript(execute, sessionTarget);
  const sessions = createSessions({
    execute,
    sessionTarget,
    spawn: spawnSession,
    followTranscript,
    live: createLiveSession(execute, sessionTarget),
    requireSessionId,
  });
  const encryption = credential.encryption;
  let embedInstancePromise: Promise<HappierEmbed> | undefined;
  const getEmbed = () => {
    embedInstancePromise ??= loadEmbedModule().then(({ createEmbed }) => createEmbed({
      apiTokens,
      createChildToken,
      signChildToken: encryption?.signChildToken,
      machineSessions: (machineId) => machine(machineId).sessions,
      sessions,
      requireSessionId,
      readSession: (sessionId, signal, readEmbedRecipient) => requestJson({
        path: `v2/sessions/${encodeURIComponent(sessionId)}`, method: 'GET', signal, readEmbedRecipient,
      }),
      getEmbedSessionRecipient: encryption === undefined ? undefined : (signal) => waitForClientMaterial(
        encryption.getEmbedSessionRecipient(readEncryptionAccess), signal ?? lifecycle.controller.signal,
      ),
    }));
    return embedInstancePromise;
  };
  const embed: HappierEmbed = Object.freeze({
    get: async (options) => (await getEmbed()).get(options),
    createSession: async (input, options) => (await getEmbed()).createSession(input, options),
    listSessions: async (input, options) => (await getEmbed()).listSessions(input, options),
    createCredential: async (input, options) => (await getEmbed()).createCredential(input, options),
  });
  const runs = createExecutionRuns<ActionExecutionOptions>({
    execute,
    sessionTarget,
    cancel: async (input, options) => {
      await executeRequest('execution.run.stream.cancel', input, options, true);
    },
  });

  let cachedActions: HappierActions | undefined;
  return Object.freeze({
    get actions() {
      return (cachedActions ??= createActions(rawExecute));
    },
    apiTokens,
    embed,
    machines,
    sessions,
    runs,
    machine,
    close: lifecycle.close,
  });
}

export function connect(options: HappierConnectOptions): HappierClient {
  const endpoint = normalizeEndpoint(options.endpoint);
  if (options.transport && (endpoint.username || endpoint.password)) {
    throw new TypeError('endpoint must not include credentials when supplying a transport');
  }
  const credential = createClientCredential(options.token);
  return createClient(endpoint, credential, createClientLifecycle(credential.dispose, options.transport));
}
