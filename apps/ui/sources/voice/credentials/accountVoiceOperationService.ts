import { acceptsRecipientOperationResponseContentType, projectRecipientOperationCredentialHeaders, projectRecipientOperationResponseBody } from '@happier-dev/cli-common/plugins/http';
import { ConnectedAccountSourceReconnectRequiredError, createPurposeTargetResolver } from '@happier-dev/cli-common/connectedAccounts';
import { fetchWithCredentialRedirectRefusal } from '@happier-dev/cli-common/homeTarget';
import { runtimeFetchManualResponse } from '@/utils/system/runtimeFetch';
import { readProviderValidationIssues, type ProviderValidationIssue } from './providerValidationFailure';
import { materializeRecipientOperationRequestV1, normalizeRecipientContractV1, type RecipientContractV1 } from '@happier-dev/protocol/plugins/recipientContractV1';
import { resolveVoiceCredentialOperationAuthorization, type VoiceCredentialAccessPhase, type VoiceCredentialOperationAuthorization, type VoiceCredentialOperationSelectedSource, type VoiceProviderContribution } from '@happier-dev/protocol/plugins/contributions/voice';
import type { PluginContributionIdentityV1 } from '@happier-dev/protocol/plugins/contribution-identity';
import type { QualifiedConnectedAccountPurposeBindingTargetV1 } from '@happier-dev/protocol/connect/connected-account-purpose-bindings';
import type { QualifiedConnectedAccountPurposeV1 } from '@happier-dev/protocol/connect/connectedAccountPurposeIdentity';
import {
  classifyVoiceProviderHttpFailure,
  type VoiceAccountOperationService,
} from '@happier-dev/plugin-sdk/voice';

import { storage } from '@/sync/domains/state/storage';
import { areAccountSettingsJsonValuesEqual } from '@/sync/domains/settings/accountSettingsStructuralEquality';
import { areAccountSettingsScopesEqual } from '@/sync/domains/settings/scope/accountSettingsScope';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { sync } from '@/sync/sync';
import { getConnectedAccountCatalogValue } from '@/sync/store/settings/connectedAccountCatalogSnapshot';
import { awaitSavedSecretCatalogMetadata } from '@/sync/engine/settings/savedSecretCatalogEngine';
import { readSavedSecretReferenceInContext } from '@/sync/api/account/apiSavedSecretCatalog';
import { captureLazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { resolveUiConnectedAccountAppRuntime } from '@/sync/ops/connectedAccounts/connectedAccountAppRuntime';
import { createUiConnectedAccountMetadataSource } from '@/sync/ops/connectedAccounts/connectedAccountFormOptions';
import { refreshConnectedAccountCatalog } from '@/sync/engine/settings/connectedAccountCatalogEngine';
import { createAbortRacer } from '@/voice/agent/voiceAgentAbort';
import {
  resolveSavedSecretReference,
  type SavedSecretReferenceResolution,
} from '@/sync/store/settings/savedSecretCatalogSnapshot';
import {
  BoundedResponseBodyError,
  readBoundedResponseBody,
} from '@/utils/system/readBoundedResponseBody';

import {
  resolveAccountVoiceCredential,
  resolveAccountVoiceCredentialSourceSelection,
} from './accountVoiceCredential';

export type AccountVoiceRecipientContractBinding = RecipientContractV1;

export type VoiceAccountOperationAttemptService =
  VoiceAccountOperationService
  & Readonly<{
    /**
     * Passive, attempt-scoped authority inspection. It performs no provider
     * request and never materializes the selected secret.
     */
    inspectAvailability(): Promise<void>;
  }>;

type AccountVoiceResponseFailureKind =
  | 'http_status'
  | 'content_type'
  | 'body_too_large'
  | 'body_read_failed'
  | 'json_projection_failed';

/**
 * Structural, provider-neutral account of *how* an operation failed.
 *
 * It deliberately carries no projection of the provider's own prose. A
 * provider error body is arbitrary prose: it can legitimately echo user or
 * startup instructions, tool definitions, account/workspace/agent identifiers,
 * and transcript fragments, none of which are byte-identical to a registered
 * credential and none of which a credential scrubber can therefore remove. The
 * Voice privacy contract is that Happier diagnostics carry typed transitions,
 * provider identity, and bounded structural facts only. JSON 422 failures may
 * add validation locations/categories, never messages, input values or context.
 */
type AccountVoiceResponseFailure = Readonly<{
  kind: AccountVoiceResponseFailureKind;
  status: number;
  statusClass: '1xx' | '2xx' | '3xx' | '4xx' | '5xx' | 'unknown';
  validation?: readonly ProviderValidationIssue[];
}>;

function responseStatusClass(status: number): AccountVoiceResponseFailure['statusClass'] {
  if (!Number.isInteger(status) || status < 100 || status > 599) return 'unknown';
  return `${Math.floor(status / 100)}xx` as AccountVoiceResponseFailure['statusClass'];
}

function responseFailure(
  response: Pick<Response, 'status'>,
  kind: AccountVoiceResponseFailureKind,
): AccountVoiceResponseFailure {
  return Object.freeze({
    kind,
    status: response.status,
    statusClass: responseStatusClass(response.status),
  });
}

function operationError(
  code: string,
  responseFailureDiagnostic?: AccountVoiceResponseFailure,
): Error {
  return Object.assign(new Error(code), {
    code,
    ...(responseFailureDiagnostic ? { responseFailure: responseFailureDiagnostic } : {}),
  });
}

function hasHeader(headers: Readonly<Record<string, string>> | undefined, name: string): boolean {
  const normalized = name.toLowerCase();
  return Object.keys(headers ?? {}).some((candidate) => candidate.toLowerCase() === normalized);
}

async function materializeAppConnectedAccountHeaders(input: Readonly<{
  settingsScope: NonNullable<AccountCredentialAuthority['settingsScope']>;
  target: QualifiedConnectedAccountPurposeBindingTargetV1;
  projection: Extract<VoiceCredentialOperationAuthorization['projection'], { kind: 'materializedHttpHeaders' }>;
  signal: AbortSignal;
}>) {
  const account = await captureLazyActionAccountContext(input.settingsScope.serverId, input.signal, undefined, input.settingsScope);
  try {
    const metadata = createUiConnectedAccountMetadataSource(account);
    const service = input.target.kind === 'account' ? input.target.account.service : input.target.service;
    const declaration = await metadata.resolveService(service, input.signal);
    if (!declaration) return null;
    const runtime = await resolveUiConnectedAccountAppRuntime(account.accountLifetime, service, input.signal);
    if (!runtime?.canMaterialize) return null;
    const resolveTarget = createPurposeTargetResolver({ ...metadata, resolveService: async () => declaration });
    let binding: Awaited<ReturnType<typeof resolveTarget.readBrokerSelection>>;
    try {
      binding = await resolveTarget.readBrokerSelection(input.target, input.signal);
    } catch (error) {
      // The daemon owns moving a pool off a signed-out member.
      if (input.target.kind === 'group' && error instanceof ConnectedAccountSourceReconnectRequiredError) return null;
      throw error;
    }
    if (!binding) throw operationError('credential_unavailable');
    // Borrowed Pool members must enter their Team's broker through the existing consumer.
    if ('borrowedMemberKey' in binding) return null;
    const rawCredentials = new Set<string>();
    const materialized = await (await runtime.acquire()).materialize({
      account: binding.account, request: input.projection.request, signal: input.signal,
      registerRawForRedaction: value => rawCredentials.add(value),
    });
    const projected = projectRecipientOperationCredentialHeaders(input.projection, materialized);
    if (projected.kind !== 'ready') {
      throw operationError(projected.kind === 'missing' ? 'credential_unavailable' : 'voice_account_operation_unauthorized');
    }
    return { headers: projected.headers, sourceCredentials: [...rawCredentials, ...Object.values(projected.headers)] };
  } finally {
    account.dispose();
  }
}

function selectedVoiceCredentialOperationSource(
  selection: ReturnType<typeof resolveAccountVoiceCredentialSourceSelection>['selection'],
): VoiceCredentialOperationSelectedSource | null {
  if (selection.kind === 'savedSecret') return Object.freeze({ kind: 'savedSecret' });
  if (selection.kind !== 'connectedAccount') return null;
  const service = selection.target.kind === 'account'
    ? selection.target.account.service
    : selection.target.service;
  return Object.freeze({ kind: 'connectedAccount', service: Object.freeze({ ...service }) });
}

type AccountCredentialAuthority = Readonly<{
  settingsScope: ReturnType<typeof storage.getState>['settingsScope'];
  providerEnvelope: unknown;
  binding: ReturnType<typeof storage.getState>['settings']['voiceSettingsV1']['credentialBindings'][number] | null;
  savedSecret: SavedSecretReferenceResolution | null;
  source: ReturnType<typeof resolveAccountVoiceCredentialSourceSelection>;
}>;

/**
 * Existing machine-error kind, reused verbatim for "the account-settings
 * snapshot could not be read right now".
 *
 * It is deliberately **not** a `VoiceProviderCredentialRemediationCode`: the
 * runtime maps those onto `provider_auth_invalid`, whose recovery action is
 * "Review credentials". Telling a user to review a credential the app never
 * managed to read is a false accusation and offers a remedy that cannot help,
 * so an indeterminate read reports the retryable kind instead.
 */
const CREDENTIAL_SNAPSHOT_INDETERMINATE_CODE = 'service_temporarily_unavailable';

/**
 * Authority read outcome.
 *
 * `captureAccountCredentialAuthority` never reports absence — an absent
 * credential is a *resolved* authority whose selection is `none` or whose
 * SavedSecret is missing. It only throws, and only because the account-settings
 * snapshot could not be read consistently (for example a `connectedAccount`
 * source whose qualified purpose binding is not in that snapshot). Collapsing
 * that throw into `null` made every consumer report `credential_unavailable`,
 * conflating "I could not determine this" with "there is no credential".
 */
type AccountCredentialAuthorityResolution =
  | Readonly<{ state: 'resolved'; authority: AccountCredentialAuthority }>
  | Readonly<{ state: 'indeterminate' }>;

type AccountOperationCredentialAuthority = Readonly<{
  resolution: AccountCredentialAuthorityResolution;
  lease: AccountCredentialAuthorityLease;
}>;

type AccountCredentialAuthorityLease = Readonly<{
  resolution: AccountCredentialAuthorityResolution;
  isAccountCurrent(): boolean;
  isCurrent(): boolean;
}>;

/** Join the catalog producers before capturing an invocation's credential authority. */
export async function awaitAccountVoiceCredentialResolution(input: Readonly<{
  signal: AbortSignal;
}>): Promise<void> {
  const scope = storage.getState().settingsScope;
  const race = createAbortRacer(input.signal);
  if (!scope) throw operationError(CREDENTIAL_SNAPSHOT_INDETERMINATE_CODE);
  try {
    await race.race(Promise.all([
      refreshConnectedAccountCatalog(scope, 'purposes'),
      awaitSavedSecretCatalogMetadata(scope),
    ]));
  } catch {
    if (input.signal.aborted) throw operationError('voice_account_operation_cancelled');
    throw operationError(CREDENTIAL_SNAPSHOT_INDETERMINATE_CODE);
  }
}

function captureAccountCredentialAuthority(
  contribution: PluginContributionIdentityV1,
  providerId: string,
  credentialSlotId: string,
  purpose: QualifiedConnectedAccountPurposeV1,
  machineId: string | null,
): AccountCredentialAuthority {
  const state = storage.getState();
  const reference = resolveAccountVoiceCredential(
    state.settings,
    contribution,
    credentialSlotId,
    machineId,
  );
  const providerEnvelope = (state.settings.voiceSettingsV1 as Readonly<{
    providers?: Readonly<Record<string, unknown>>;
  }> | undefined)?.providers?.[providerId] ?? null;
  const purposes = state.settingsScope
    ? getConnectedAccountCatalogValue(state.settingsScope, 'purposes')
    : null;
  const source = resolveAccountVoiceCredentialSourceSelection({
    settings: state.settings,
    connectedPurposes: purposes?.status === 'ready' && !purposes.stale ? purposes.value : null,
    contribution,
    credentialSlotId,
    purpose,
    machineId,
  });
  const savedSecret = reference
    ? resolveSavedSecretReference(state.settingsScope, state.settings.secrets, reference.secretId, { includeMaterial: false })
    : null;
  return {
    settingsScope: state.settingsScope,
    providerEnvelope,
    binding: state.settings.voiceSettingsV1.credentialBindings.find(
      (candidate) => candidate.contribution.pluginId === contribution.pluginId
        && candidate.contribution.localId === contribution.localId
        && candidate.credentialSlotId === credentialSlotId,
    ) ?? null,
    savedSecret,
    source,
  };
}

function resolveAccountCredentialAuthority(
  contribution: PluginContributionIdentityV1,
  providerId: string,
  credentialSlotId: string,
  purpose: QualifiedConnectedAccountPurposeV1,
  machineId: string | null,
): AccountCredentialAuthorityResolution {
  try {
    return Object.freeze({
      state: 'resolved' as const,
      authority: captureAccountCredentialAuthority(
        contribution,
        providerId,
        credentialSlotId,
        purpose,
        machineId,
      ),
    });
  } catch {
    return Object.freeze({ state: 'indeterminate' as const });
  }
}

function isSameAccountCredentialAuthority(
  left: AccountCredentialAuthority,
  right: AccountCredentialAuthority,
): boolean {
  return (left.settingsScope === right.settingsScope
    || areAccountSettingsScopesEqual(left.settingsScope, right.settingsScope))
    && areAccountSettingsJsonValuesEqual(left.providerEnvelope, right.providerEnvelope)
    && areAccountSettingsJsonValuesEqual(left.binding, right.binding)
    && areAccountSettingsJsonValuesEqual(left.savedSecret, right.savedSecret)
    && areAccountSettingsJsonValuesEqual(left.source, right.source);
}

function createAccountCredentialAuthorityLease(input: Readonly<{
  contribution: PluginContributionIdentityV1;
  providerId: string;
  credentialSlotId: string;
  purpose: QualifiedConnectedAccountPurposeV1;
  machineId: string | null;
  isCurrent(): boolean;
}>): AccountCredentialAuthorityLease {
  // The settings/source comparison identifies the selected credential, but a
  // logout followed by re-entry to the same Account can publish identical
  // settings. Capture the incumbent Account lifetime as the canonical fence
  // for this invocation; no second Account owner or retained watcher is needed.
  const accountScopeLifetime = captureActiveServerAccountScopeLifetime();
  const resolution = resolveAccountCredentialAuthority(
    input.contribution,
    input.providerId,
    input.credentialSlotId,
    input.purpose,
    input.machineId,
  );
  const isAccountCurrent = () => input.isCurrent()
    && (accountScopeLifetime === null || accountScopeLifetime.isCurrent());
  return Object.freeze({
    resolution,
    isAccountCurrent,
    isCurrent: () => {
      if (
        resolution.state !== 'resolved'
        || !isAccountCurrent()
      ) return false;
      const current = resolveAccountCredentialAuthority(
        input.contribution,
        input.providerId,
        input.credentialSlotId,
        input.purpose,
        input.machineId,
      );
      return current.state === 'resolved'
        && isSameAccountCredentialAuthority(resolution.authority, current.authority);
    },
  });
}

/**
 * Captures the canonical non-secret account credential authority for one host
 * invocation. It shares the exact source/settings comparator used by
 * host-mediated Voice operations, so raw access cannot reselect a changed
 * source halfway through the same provider callback.
 */
export function createAccountVoiceCredentialAuthorityLease(input: Readonly<{
  contribution: PluginContributionIdentityV1;
  providerId: string;
  credentialSlotId: string;
  purpose: QualifiedConnectedAccountPurposeV1;
  machineId?: string | null;
  isCurrent(): boolean;
}>): Readonly<{ isCurrent(): boolean }> {
  const lease = createAccountCredentialAuthorityLease({
    ...input,
    machineId: input.machineId ?? null,
  });
  return Object.freeze({ isCurrent: lease.isCurrent });
}

async function readBoundedBody(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  try {
    return await readBoundedResponseBody({
      response,
      maxBytes,
      signal,
    });
  } catch (error) {
    if (signal.aborted) {
      throw operationError('voice_account_operation_cancelled');
    }
    throw operationError(
      'provider_response_invalid',
      responseFailure(
        response,
        error instanceof BoundedResponseBodyError && error.code === 'body_too_large'
          ? 'body_too_large'
          : 'body_read_failed',
      ),
    );
  }
}

function composeAccountOperationSignal(
  authoritySignal: AbortSignal,
  requestSignal: AbortSignal,
): Readonly<{ signal: AbortSignal; dispose(): void }> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (authoritySignal.aborted || requestSignal.aborted) abort();
  authoritySignal.addEventListener('abort', abort, { once: true });
  requestSignal.addEventListener('abort', abort, { once: true });
  return Object.freeze({
    signal: controller.signal,
    dispose() {
      authoritySignal.removeEventListener('abort', abort);
      requestSignal.removeEventListener('abort', abort);
    },
  });
}

/**
 * Trusted first-party UI binding for the public Voice account-operation
 * contract. The account SavedSecret is materialized only after the declared
 * request has been validated and only for the duration of the exact fetch.
 */
export function createAccountVoiceOperationService(input: Readonly<{
  providerId: string;
  contribution: PluginContributionIdentityV1;
  declaration: Extract<VoiceProviderContribution, Readonly<{ kind: 'conversation' }>>;
  /** Host-owned lifecycle phase bound by external Voice activation. */
  phase: Exclude<VoiceCredentialAccessPhase, 'speech'>;
  recipientContract: AccountVoiceRecipientContractBinding;
  signal: AbortSignal;
  isCurrent: () => boolean;
  fetch?: typeof globalThis.fetch;
  materializeSecret?: () => Promise<string | null> | string | null;
  allowAppConnectedAccountMaterialization?: boolean;
  /**
   * The selection is passed rather than re-read: the daemon resolves its own
   * current Connected Account independently, so the executor must name the
   * exact selection this operation's captured authority was resolved under.
   */
  executeConnectedAccountOperation?: (input: Readonly<{
    operationId: string;
    parameters: Parameters<VoiceAccountOperationService['request']>[0]['parameters'];
    selection: QualifiedConnectedAccountPurposeBindingTargetV1;
    signal: AbortSignal;
  }>) => ReturnType<VoiceAccountOperationService['request']>;
}>): VoiceAccountOperationAttemptService {
  const fetchImpl = input.fetch ?? runtimeFetchManualResponse;
  const recipientContract = normalizeRecipientContractV1(input.recipientContract);
  const credentialSlotId = recipientContract.credentialSlot.id;
  const credentialBindingPurpose = Object.freeze({
    consumer: input.contribution,
    purpose: input.declaration.credentials!.slot.purpose,
  });
  const operationAuthorities = new Map<string, AccountOperationCredentialAuthority>(
    recipientContract.operations.map((operation) => [
      operation.id,
      (() => {
        const lease = createAccountCredentialAuthorityLease({
          contribution: input.contribution,
          providerId: input.providerId,
          credentialSlotId,
          // Source selection belongs to the credential slot. The operation's
          // distinct purpose is consumed only by the recipient materializer.
          purpose: credentialBindingPurpose,
          machineId: null,
          isCurrent: input.isCurrent,
        });
        return Object.freeze({
          resolution: lease.resolution,
          lease,
        });
      })(),
    ]),
  );
  const isAuthorityCurrent = (
    operationAuthority: AccountOperationCredentialAuthority,
  ): boolean => operationAuthority.lease.isCurrent();
  const needsResolution = [...operationAuthorities.values()].some(({ resolution }) =>
    resolution.state !== 'resolved' || resolution.authority.savedSecret?.status === 'temporarily_unavailable');
  let readiness: Promise<void> | undefined;
  const ensureAuthorityReady = async () => {
    if (!needsResolution) return;
    readiness ??= awaitAccountVoiceCredentialResolution({
      signal: input.signal,
    }).then(() => {
      for (const operation of recipientContract.operations) {
        const lease = createAccountCredentialAuthorityLease({
          contribution: input.contribution, providerId: input.providerId, credentialSlotId,
          purpose: credentialBindingPurpose, machineId: null, isCurrent: input.isCurrent,
        });
        operationAuthorities.set(operation.id, { resolution: lease.resolution, lease });
      }
    });
    await readiness;
  };
  const inspectOperationAvailability = async (
    operationId: string,
    operationAuthority: AccountOperationCredentialAuthority,
  ): Promise<VoiceCredentialOperationAuthorization> => {
    const captured = operationAuthority.resolution;
    if (input.signal.aborted) {
      throw operationError('voice_account_operation_cancelled');
    }
    if (captured.state !== 'resolved') {
      throw operationError(CREDENTIAL_SNAPSHOT_INDETERMINATE_CODE);
    }
    const accountAuthority = captured.authority;
    if (!isAuthorityCurrent(operationAuthority)) {
      throw operationError('voice_account_operation_cancelled');
    }
    const selectedSource = selectedVoiceCredentialOperationSource(
      accountAuthority.source.selection,
    );
    if (!selectedSource) {
      throw operationError('credential_unavailable');
    }
    const authorization = resolveVoiceCredentialOperationAuthorization({
      pluginId: input.contribution.pluginId,
      contributionId: input.contribution.localId,
      contribution: input.declaration,
      selectedSource,
      phase: input.phase,
      operationId,
    });
    if (!authorization) {
      throw operationError('voice_account_operation_unauthorized');
    }
    if (authorization.projection.kind === 'materializedHttpHeaders') {
      if (accountAuthority.source.selection.kind !== 'connectedAccount') {
        throw operationError('voice_account_operation_unauthorized');
      }
      if (!input.executeConnectedAccountOperation) {
        throw operationError('credential_unavailable');
      }
      return authorization;
    }
    if (accountAuthority.source.selection.kind !== 'savedSecret' || accountAuthority.savedSecret?.status !== 'ready') {
      throw operationError('credential_unavailable');
    }
    return authorization;
  };
  const inspectAvailability = async (): Promise<void> => {
    await ensureAuthorityReady();
    for (const [operationId, operationAuthority] of operationAuthorities) {
      await inspectOperationAvailability(operationId, operationAuthority);
    }
  };
  return Object.freeze({
    inspectAvailability,
    async request(request) {
      const operationSignal = composeAccountOperationSignal(input.signal, request.signal);
      let selectedOperationAuthority: AccountOperationCredentialAuthority | null = null;
      let mutationDispatched = false;
      let rejectedMutation: Error | null = null;
      try {
        if (operationSignal.signal.aborted || !input.isCurrent()) {
          throw operationError('voice_account_operation_cancelled');
        }
        let materialized: ReturnType<typeof materializeRecipientOperationRequestV1>;
        try {
          materialized = materializeRecipientOperationRequestV1({
            contract: recipientContract,
            operationId: request.operationId,
            parameters: request.parameters,
          });
        } catch {
          throw operationError('voice_account_operation_unauthorized');
        }
        const operation = materialized.operation;
        await ensureAuthorityReady();
        const operationAuthority = operationAuthorities.get(operation.id);
        if (!operationAuthority) {
          throw operationError('voice_account_operation_unauthorized');
        }
        selectedOperationAuthority = operationAuthority;
        let finalUrl: URL;
        try {
          finalUrl = new URL(materialized.url);
        } catch {
          throw operationError('voice_account_operation_unauthorized');
        }
        if (
          finalUrl.origin !== operation.request.origin
          || finalUrl.protocol !== 'https:'
          || finalUrl.username
          || finalUrl.password
          || hasHeader(materialized.headers, operation.request.credential.name)
        ) {
          throw operationError('voice_account_operation_unauthorized');
        }
        const authorization = await inspectOperationAvailability(operation.id, operationAuthority);
        const capturedAuthority = operationAuthority.resolution;
        if (capturedAuthority.state !== 'resolved') {
          throw operationError(CREDENTIAL_SNAPSHOT_INDETERMINATE_CODE);
        }
        const accountAuthority = capturedAuthority.authority;
        let credentialHeaders: Readonly<Record<string, string>>;
        let sourceCredentials: readonly string[];
        if (authorization.projection.kind === 'materializedHttpHeaders') {
          if (accountAuthority.source.selection.kind !== 'connectedAccount') {
            throw operationError('voice_account_operation_unauthorized');
          }
          const selection = accountAuthority.source.selection.target;
          const appMaterial = input.allowAppConnectedAccountMaterialization && accountAuthority.settingsScope
            ? await materializeAppConnectedAccountHeaders({
                settingsScope: accountAuthority.settingsScope,
                target: selection, projection: authorization.projection, signal: operationSignal.signal,
              })
            : null;
          if (!appMaterial) {
            const executeConnectedAccountOperation = input.executeConnectedAccountOperation;
            if (!executeConnectedAccountOperation) throw operationError('credential_unavailable');
            mutationDispatched = operation.effect === 'mutation';
            const response = await executeConnectedAccountOperation({
              operationId: operation.id,
              parameters: request.parameters,
              selection,
              signal: operationSignal.signal,
            });
            const httpFailure = response && classifyVoiceProviderHttpFailure(response.status);
            if (mutationDispatched && response && httpFailure) {
              rejectedMutation = operationError(httpFailure, responseFailure(response, 'http_status'));
            }
            if (operationSignal.signal.aborted || !operationAuthority.lease.isAccountCurrent()) {
              throw rejectedMutation ?? operationError('voice_account_operation_cancelled');
            }
            if (!response) throw operationError('credential_unavailable');
            return response;
          }
          credentialHeaders = appMaterial.headers;
          sourceCredentials = appMaterial.sourceCredentials;
        } else {
          const { savedSecret, settingsScope } = accountAuthority;
          if (!savedSecret || savedSecret.status !== 'ready' || !settingsScope) {
            throw operationError('voice_account_operation_unauthorized');
          }
          if (!isAuthorityCurrent(operationAuthority)) {
            throw operationError('voice_account_operation_cancelled');
          }
          let sourceCredential: string | null;
          if (savedSecret.kind === 'shared_resource') {
            if (savedSecret.revision === null) throw operationError('credential_unavailable');
            // Home admits use of this exact revision immediately before provider dispatch.
            const context = await captureLazyActionAccountContext(settingsScope.serverId, operationSignal.signal, undefined, settingsScope);
            try {
              const read = await readSavedSecretReferenceInContext(context, savedSecret.ref, operationSignal.signal, {
                expectedRevision: savedSecret.revision,
                requireManage: false,
                isCurrent: () => isAuthorityCurrent(operationAuthority),
              });
              if (!read.ok) throw operationError('voice_account_operation_cancelled');
              sourceCredential = read.value;
            } finally {
              context.dispose();
            }
          } else {
            const materializeSecret = input.materializeSecret ?? (() => {
              const secret = resolveSavedSecretReference(settingsScope, storage.getState().settings.secrets, savedSecret.ref).secret;
              return secret ? sync.decryptSecretValue(secret.encryptedValue) : null;
            });
            sourceCredential = await materializeSecret();
          }
          if (!sourceCredential) throw operationError('credential_unavailable');
          credentialHeaders = Object.freeze({
            [operation.request.credential.name]: operation.request.credential.format === 'bearer'
              ? `Bearer ${sourceCredential}`
              : sourceCredential,
          });
          sourceCredentials = Object.freeze([sourceCredential]);
        }
        if (operationSignal.signal.aborted || !isAuthorityCurrent(operationAuthority)) {
          throw operationError('voice_account_operation_cancelled');
        }
        const requestBody = materialized.body ? Uint8Array.from(materialized.body).buffer : null;
        mutationDispatched = operation.effect === 'mutation';
        const response = await fetchWithCredentialRedirectRefusal(materialized.url, {
          method: materialized.method,
          headers: {
            ...materialized.headers,
            ...credentialHeaders,
          },
          ...(requestBody ? { body: requestBody } : {}),
          signal: operationSignal.signal,
        }, fetchImpl, new Set(Object.keys(credentialHeaders).map(name => name.toLowerCase())));
        const httpFailure = classifyVoiceProviderHttpFailure(response.status);
        if (mutationDispatched && httpFailure) {
          rejectedMutation = operationError(httpFailure, responseFailure(response, 'http_status'));
        }
        // The credential was admitted before dispatch. Re-selection applies to
        // the next acquisition; this finite response keeps its Account lifetime.
        if (operationSignal.signal.aborted || !operationAuthority.lease.isAccountCurrent()) {
          await response.body?.cancel().catch(() => undefined);
          throw rejectedMutation ?? operationError('voice_account_operation_cancelled');
        }
        const responseContentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
        if (httpFailure) {
          let validation: readonly ProviderValidationIssue[] = [];
          if (response.status === 422 && operation.response.contentTypes.includes(responseContentType)) {
            try {
              const bytes = await readBoundedBody(response, operation.response.maxBytes, operationSignal.signal);
              validation = readProviderValidationIssues(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), sourceCredentials);
            } catch { /* Optional diagnostics never replace the provider's known rejection. */ }
          } else {
            await response.body?.cancel().catch(() => undefined);
          }
          const rejection = operationError(
            httpFailure,
            { ...responseFailure(response, 'http_status'), ...(validation.length ? { validation } : {}) },
          );
          if (mutationDispatched) rejectedMutation = rejection;
          throw rejection;
        }
        if (!acceptsRecipientOperationResponseContentType(operation.response, responseContentType)) {
          await response.body?.cancel().catch(() => undefined);
          throw operationError(
            'provider_response_invalid',
            responseFailure(response, 'content_type'),
          );
        }
        const responseBody = response.body === null ? new Uint8Array() : await readBoundedBody(
          response,
          operation.response.maxBytes,
          operationSignal.signal,
        );
        if (operationSignal.signal.aborted || !operationAuthority.lease.isAccountCurrent()) {
          throw operationError('voice_account_operation_cancelled');
        }
        const body = projectRecipientOperationResponseBody(
          operation.response,
          responseBody,
          sourceCredentials,
        );
        if (body === null) {
          throw operationError('provider_response_invalid', responseFailure(response, 'json_projection_failed'));
        }
        return Object.freeze({
          status: response.status,
          finalUrl: materialized.url,
          headers: Object.freeze<Record<string, string>>(responseContentType ? { 'content-type': responseContentType } : {}),
          body,
        });
      } catch (error) {
        if (rejectedMutation !== null && error === rejectedMutation) throw error;
        if (
          (mutationDispatched && error instanceof TypeError)
          || operationSignal.signal.aborted
          || !input.isCurrent()
          || (selectedOperationAuthority !== null
            && selectedOperationAuthority.resolution.state === 'resolved'
            && !selectedOperationAuthority.lease.isAccountCurrent())
        ) {
          // A transport failure, retirement or cancellation cannot establish
          // the outcome of a mutation already sent to the provider.
          throw operationError(mutationDispatched
            ? 'voice_account_operation_outcome_unknown'
            : 'voice_account_operation_cancelled');
        }
        throw error;
      } finally {
        operationSignal.dispose();
      }
    },
  });
}
