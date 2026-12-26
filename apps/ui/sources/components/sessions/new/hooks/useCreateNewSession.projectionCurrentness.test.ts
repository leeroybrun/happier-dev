import { installationRecipientAnswerFixture } from '../../../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import type { PrivateLabelReadV1 } from '@happier-dev/protocol/crypto/privateLabelV1';
import { createAccountKvHttpFixture } from '@/dev/testkit/fixtures/accountKvHttpFixture';
import { createUnservedHttpReadLedger } from '@/dev/testkit/harness/unservedHttpReads';
import 'fake-indexeddb/auto';
import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createDeferred, renderHook, renderScreen } from '@/dev/testkit';
import { createMachineFixture, createMachineReadBatchResponseFixture, createPlainMachineRowFixture, createPlainSharedMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createPlainAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { createExistingSessionDirectoryPreflightResult, createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { AutomationDefinitionCreateRequestSchema, AutomationDefinitionDetailSchema, type AutomationDefinitionDetail } from '@happier-dev/protocol/automations/automationApiV3';
import { createAuthoringMemoryHttpBoundary } from '@/dev/testkit/mocks/authoringMemoryHttp';
import { createArtifactStoreBoundary } from '@/dev/testkit/harness/artifactStoreBoundary';
import { configureConnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { installRealActionExecutorModuleLoader } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { createExternalActionAccountHttpBoundary } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { installSessionPaneRuntimeTestHarness } from '@/components/sessions/panes/sessionPaneRuntimeTestHarness';
import { installNewSessionScreenModelCommonModuleMocks } from './newSessionScreenModelTestHelpers';
import { createNewSessionPromptStore } from './screenModel/newSessionPromptStore';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { AccountProfileSchema} from '@happier-dev/protocol/account/profile';
import { PluginProjectionV2Schema} from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { SessionSpawnNewInputV2Schema, type SessionSpawnNewInputV2} from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { type SessionSpawnNewResultV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { deriveSessionCreationTagV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationIdentityV1';
import { RPC_METHODS, RPC_ERROR_CODES } from '@happier-dev/protocol/rpc';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import type { HandleCreateSessionOptions, useCreateNewSession } from './useCreateNewSession';
import { SessionAuthoringValueV1Schema } from '@happier-dev/protocol/sessions/authoring/index';
import type { DaemonMergedProjectionInputs } from '@/agents/backendCatalog/loadDaemonMergedProjectionInputs';
import { managedMachineActionEndpointPathV1, ManagedMachineActionOutputSchemasV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { ManagedMachineV1Schema, type ManagedMachineV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { ACTION_OPERATION_RPC_METHODS_V1, ACTION_OPERATION_RPC_METHODS_V2 } from '@happier-dev/protocol/actions/operations/v1';
import type { NewSessionLaunchAttempt } from '../modules/newSessionLaunchAttempt';
import type { NewSessionConnectedServicesSelectionContentProps } from '../components/NewSessionConnectedServicesSelectionContent';
import { PROFILE_TRANSFER_ROUTE_V1 } from '@happier-dev/protocol/profiles/profileTransferV1';
import { PROFILE_ROWS_ROUTE_V1, PROFILE_REFERENCE_GUARD_ROUTE_V1, ProfileRowsListResponseV1Schema } from '@happier-dev/protocol/profiles/profileRecordV1';
import { ExternalActionRequestEnvelopeV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import { AuthTokenProvenanceSchema } from '@happier-dev/protocol/auth/authToken';
import { buildAcpConfigOptionOverridesV1 } from '@happier-dev/protocol/sessions/metadata/overrides';
import { MANAGED_PRESET_ACQUIRE_ROUTING_PATH_V1 } from '@happier-dev/protocol/machines/managed/managedMachinePresetV1';
import { SessionSpawnNewResultV1Schema, projectSessionSpawnNewActionResultV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { buildNewSessionLaunchIntentSignature, type NewSessionPreparedInstructions } from '../modules/newSessionLaunchIntent';
import type { TeamCredentialResourceCatalogEntryV1 } from '@happier-dev/protocol/teams';
import { BUNDLED_CANONICAL_AGENT_DECLARATIONS } from '@/agents/registry/generatedBundledPluginEntries';

// Register the person-dialog boundary before the runtime harness imports its owners.
// The screen helpers register this boundary again, so both answer from one dialog.
const readPersonDialog = vi.hoisted(() => {
    let dialog: Promise<Record<string, unknown>> | undefined;
    return () => dialog ??= import('@/dev/testkit/mocks/modal').then(({ createModalModuleMock }) => createModalModuleMock().module);
});
vi.mock('@/modal', () => readPersonDialog());
// The same for copy: a module the harness loads first must not read the real text while the screen reads keys.
const readScreenText = vi.hoisted(() => {
    let text: Promise<Record<string, unknown>> | undefined;
    return () => text ??= import('@/dev/testkit/mocks/text').then(({ createTextModuleMock }) => createTextModuleMock());
});
vi.mock('@/text', () => readScreenText());
// Static owner imports can reach Socket.IO before runtime setup; replace only its external transport.
vi.mock('socket.io-client', async (importOriginal) => (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));

const identity = { pluginId: 'acme.review', localId: 'provider' } as const;
const agentId = 'acme.review/provider';
const agentTarget = { kind: 'agent', identity } as const;
const connectedAccountDeclaration = { purpose: 'model-api', service: { pluginId: 'acme.review', localId: 'auth' } } as const;
const spawnTarget = { kind: 'backend', backendId: agentId } as const;
const spawnRequests: SessionSpawnNewInputV2[] = [];
const projectionBoundaryRequests: string[] = [];
let purposeRowReadCount = 0;
let purposeRowForbidden = false;
let sharedGuestMachine = false;
let spawnResult: ReturnType<typeof createDeferred<SessionSpawnNewResultV1>>;
let spawnOperationTerminal: ReturnType<typeof createDeferred<void>> | null = null;
let authoringHttp: ReturnType<typeof createAuthoringMemoryHttpBoundary>;
let instructionsArtifacts: ReturnType<typeof createArtifactStoreBoundary>;
let instructionsCreateUnavailable = false;
let instructionsCreateGate: ReturnType<typeof createDeferred<void>> | null = null;
let instructionsCreateReached: ReturnType<typeof createDeferred<void>> | null = null;
let restoreActionExecutorModuleLoader: (() => void) | undefined;
let managedMachine: ManagedMachineV1 | null = null;
/** The sealed Preset content Home returns beside an opaque row. */
let managedPresetContent: unknown = null;
/** What each Session request says the person already confirmed. */
const spawnConfirmations: unknown[] = [];
let managedOperationSettled = false;
let managedOperationWait: Promise<void> | null = null;
/** The controller's operation runs until it is asked to stop; `settled` is when it has. */
let managedStop: { requests: unknown[]; settled: ReturnType<typeof createDeferred<void>>; childSessionId?: string } | null = null;
let managedDeleteSettings: ReturnType<typeof ActionsSettingsV1Schema.parse> | null = null;
const managedDeleteRequests: Array<{ actionId: string; target: unknown; input: unknown }> = [];
let managedActionHttp: Awaited<ReturnType<typeof createExternalActionAccountHttpBoundary>> | null = null;
const managedAcquireRequests: unknown[] = [];
const managedCancelRequests: unknown[] = [];
let managedCancelRefused = false;
let managedFailedOperationId: string | null = null;
let managedOperationUnreadable = false;
/** Why the controller could not remove the computer, where a case names it. */
let managedDeleteFailure: string | null = null;
const removedMachine = (machine: ManagedMachineV1): ManagedMachineV1 => ({ ...machine, desired: 'delete', allocation: 'confirmed-absent',
    resource: undefined, enrolledMachineId: undefined, nativeOperationRef: undefined, intentRevision: machine.intentRevision + 1 });
/** What the controller says of the first creation, where a case names it. */
let managedFirstOperation: Record<string, unknown> | null = null;
/** The Session Home holds under the first request's creation key. */
let managedSessionLeft: string | null = null;
/** The first message the Home holds for that Session, by its id. */
let managedFirstMessage: string | null = null;
const managedSessionLookups: unknown[] = [];
let managedSessionLookupGate: Promise<void> | null = null;
let managedConsentHttp: ((path: string, init?: RequestInit) => Promise<Response | null>) | null = null;
let managedConsentRpc: ((method: string, params: unknown) => Promise<unknown | null>) | null = null;
const scopeRules = new Map<string, AutomationDefinitionDetail>();

beforeEach(async () => {
    const { Modal } = await import('@/modal');
    vi.mocked(Modal.confirm).mockReset().mockResolvedValue(false);
    vi.mocked(Modal.prompt).mockReset().mockResolvedValue(null);
    unservedReads.reset();
    accountKv.reset();
    unservedReads.reportOnFailure();
    spawnRequests.length = 0;
    projectionBoundaryRequests.length = 0;
    purposeRowReadCount = 0;
    purposeRowForbidden = false;
    sharedGuestMachine = false;
    managedMachine = null;
    managedPresetContent = null;
    spawnConfirmations.length = 0;
    managedOperationSettled = false;
    managedOperationWait = null;
    managedStop = null;
    managedDeleteSettings = null;
    managedDeleteRequests.length = 0;
    managedActionHttp = null;
    managedAcquireRequests.length = 0;
    managedConsentHttp = null;
    managedCancelRequests.length = 0;
    managedCancelRefused = false;
    managedFailedOperationId = null;
    managedOperationUnreadable = false;
    managedFirstOperation = null;
    managedDeleteFailure = null;
    managedSessionLeft = null;
    managedFirstMessage = null;
    managedSessionLookups.length = 0;
    managedSessionLookupGate = null;
    managedConsentRpc = null;
    scopeRules.clear();
    spawnResult = createDeferred<SessionSpawnNewResultV1>();
    spawnOperationTerminal = null;
    authoringHttp = createAuthoringMemoryHttpBoundary();
    instructionsArtifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'account-a', encryptionMode: 'plain' });
    instructionsCreateUnavailable = false;
    instructionsCreateGate = null;
    instructionsCreateReached = null;
    restoreActionExecutorModuleLoader = await installRealActionExecutorModuleLoader();
});
afterEach(async () => {
    restoreActionExecutorModuleLoader?.();
    (await import('@/sync/domains/actionOperations/actionOperationStore')).actionOperationStore.reset();
});
installNewSessionScreenModelCommonModuleMocks({ modal: readPersonDialog, text: readScreenText });
const unservedReads = createUnservedHttpReadLedger();
/** The Home keeps what the person was already told, so one press is asked once. */
const accountKv = createAccountKvHttpFixture();
// Use the browser's real asynchronous adapter beneath the pane transport fixture.
vi.doUnmock('@/sync/domains/state/browserRecordStorage');
const runtime = installSessionPaneRuntimeTestHarness({
    unservedReads,
    sessionId: 'created-session',
    credentials: { token: `e30.${Buffer.from(JSON.stringify({ sub: 'account-a', sid: 'sign-in-a', tokenEpoch: 0,
        provenance: AuthTokenProvenanceSchema.parse({ v: 1, kind: 'account', authority: 'present_user' }),
    })).toString('base64url')}.signature` },
    accountCurrentness: () => createPlainAccountEncryptionCurrentnessFixture(),
    // The Plain Home of every case; the App keeps the first answer it reads.
    features: () => createRootLayoutFeaturesResponse({ features: {
        encryption: { plaintextStorage: { enabled: true } }, e2ee: { keylessAccounts: { enabled: true } },
    } }),
    request: async (url, init) => {
        const requestUrl = new URL(String(url));
        const kvResponse = await accountKv.handleFetch(String(url), init);
        if (kvResponse) return kvResponse;
        const consentResponse = await managedConsentHttp?.(requestUrl.pathname, init);
        if (consentResponse) return consentResponse;
        const actionBoundary = managedActionHttp;
        if (actionBoundary) {
            if (requestUrl.pathname === '/v1/machines/read-batch') return createMachineReadBatchResponseFixture(init?.body,
                id => id === actionBoundary.machine.id ? actionBoundary.machine
                    : createPlainMachineRowFixture({ id, accountId: 'account-a' }));
            const actionResponse = await actionBoundary.handle(requestUrl, init);
            if (actionResponse) return actionResponse;
        }
        // Delete's real dependency reader crosses these Home HTTP boundaries before presenting its review.
        if (managedDeleteSettings && managedMachine) {
            if (requestUrl.pathname === '/v1/deployments/machine-references') return Response.json({
                homeId: managedMachine.homeId, machineId: managedMachine.enrolledMachineId,
                coverage: 'complete', references: [], nextCursor: null,
            });
            if (requestUrl.pathname === '/v1/machines/pools/list') return Response.json({ pools: [] });
            if (requestUrl.pathname === PROFILE_ROWS_ROUTE_V1) return Response.json(ProfileRowsListResponseV1Schema.parse({
                status: 'listed', rows: [], nextCursor: null, complete: true, diagnostics: [],
                referenceGuardRevision: 'absent', transferControl: { status: 'absent' },
            }));
            if (requestUrl.pathname === PROFILE_REFERENCE_GUARD_ROUTE_V1) return Response.json({ status: 'ready', revision: 'absent' });
            if (requestUrl.pathname === PROFILE_TRANSFER_ROUTE_V1) return Response.json({ status: 'absent' });
        }
        if (requestUrl.pathname === '/v3/automations') {
            if ((init?.method ?? 'GET') === 'GET') return Response.json({ automations: [...scopeRules.values()].map(({ executionRecipe: _private, ...row }) => ({
                ...row, triggers: row.triggers.map(({ triggerDefinitionEnvelope: _envelope, ...trigger }) => trigger),
            })), nextCursor: null });
            const input = AutomationDefinitionCreateRequestSchema.parse(JSON.parse(String(init?.body)));
            const row = AutomationDefinitionDetailSchema.parse({ id: input.automationId, name: input.name, description: input.description ?? null,
                enabled: input.enabled, targetType: null, existingSessionId: null, templateVersion: 1, createdAt: 1, updatedAt: 1, lastRunAt: null,
                workflowDefinitionId: input.workflowDefinitionId ?? null, scopeSessionId: input.scopeSessionId ?? null, executionRecipe: input.executionRecipe,
                assignments: (input.assignments ?? []).map(value => ({ ...value, enabled: value.enabled ?? true, priority: value.priority ?? 0, updatedAt: 1 })),
                triggers: input.triggers.map(value => ({ ...value.trigger, id: value.triggerId, revision: 0, createdAt: 1, updatedAt: 1,
                    remainingOccurrences: null, status: { state: 'waiting', runId: null }, triggerDefinitionEnvelope: null })) });
            scopeRules.set(row.id, row);
            return Response.json(row);
        }
        if (instructionsCreateUnavailable && requestUrl.pathname === '/v1/artifacts' && init?.method === 'POST') {
            return Response.json({ error: 'unavailable' }, { status: 503 });
        }
        if (requestUrl.pathname === '/v1/artifacts' && init?.method === 'POST' && instructionsCreateGate) {
            instructionsCreateReached?.resolve();
            await instructionsCreateGate.promise;
        }
        const artifactResponse = instructionsArtifacts.handle(`${requestUrl.pathname}${requestUrl.search}`, init);
        if (artifactResponse) return await artifactResponse;
        if (requestUrl.pathname === managedMachineActionEndpointPathV1('machines.managed.cancel') && managedMachine) {
            managedCancelRequests.push(JSON.parse(String(init?.body)));
            if (managedCancelRefused) return Response.json({ code: 'intent_changed' }, { status: 409 });
            managedMachine = { ...managedMachine, creationState: 'canceled', allocation: 'confirmed-absent', desired: 'delete',
                intentRevision: managedMachine.intentRevision + 1 };
            return Response.json({ machine: managedMachine });
        }
        if (requestUrl.pathname === '/v2/sessions/lookup-by-tags') {
            managedSessionLookups.push(JSON.parse(String(init?.body)));
            await managedSessionLookupGate;
            const id = managedSessionLeft;
            if (!id) return Response.json({ sessions: [] });
            const { createSessionMetadataHttpBoundary } = await import('@/dev/testkit/harness/sessionMetadataHttpBoundary');
            const row = createSessionMetadataHttpBoundary(() => ({ [id]: createSessionFixture({ id }) })).handle(`https://session-pane.test/v2/sessions/${id}`);
            return Response.json({ sessions: [(await row!.json() as { session: unknown }).session] });
        }
        if (managedSessionLeft && requestUrl.pathname.startsWith(`/v2/sessions/${managedSessionLeft}`)) {
            const id = managedSessionLeft;
            if (requestUrl.pathname.endsWith('/pending')) return Response.json({ pending: [] });
            const localId = /\/messages\/by-local-id\/([^/]+)$/.exec(requestUrl.pathname)?.[1];
            if (localId) return managedFirstMessage === null ? Response.json({ error: 'Message not found' }, { status: 404 })
                : Response.json({ message: { id: 'first', seq: 1, localId: decodeURIComponent(localId), messageRole: 'user', createdAt: 1, updatedAt: 1,
                    content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: managedFirstMessage } } } } });
            const { createSessionMetadataHttpBoundary } = await import('@/dev/testkit/harness/sessionMetadataHttpBoundary');
            const row = createSessionMetadataHttpBoundary(() => ({ [id]: createSessionFixture({ id }) })).handle(String(url));
            if (row) return await row;
        }
        if (new URL(String(url)).pathname === managedMachineActionEndpointPathV1('machines.managed.get')) {
            if (!managedMachine) return Response.json({ code: 'managed_not_found' }, { status: 404 });
            return Response.json(managedPresetContent ? { machine: managedMachine, presetContent: managedPresetContent } : managedMachine);
        }
        if (requestUrl.pathname === managedMachineActionEndpointPathV1('machines.managed.list')) {
            return Response.json(ManagedMachineActionOutputSchemasV1['machines.managed.list'].parse({
                machines: managedMachine ? [managedPresetContent ? { machine: managedMachine, presetContent: managedPresetContent } : managedMachine] : [],
            }));
        }
        if (new URL(String(url)).pathname === '/v2/account/settings') {
            if (managedDeleteSettings) return Response.json({ content: { t: 'plain', v: { actionsSettingsV1: managedDeleteSettings } }, version: 1 });
            return Response.json({ content: { t: 'plain', v: {} }, version: 1 });
        }
        if (requestUrl.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`) return Response.json({ status: 'listed', rows: [], coverage: 'complete' });
        if (requestUrl.pathname === '/v1/account/entity-rows/connected-accounts/purposes') {
            if (init?.method !== 'POST') purposeRowReadCount += 1;
            if (purposeRowForbidden) return Response.json({ error: 'forbidden' }, { status: 403 });
            return Response.json({ status: 'present', revision: 1,
                content: { t: 'plain', v: { key: 'purposes', value: { v: 1, bindings: [] } } } });
        }
        if (requestUrl.pathname === '/v1/machines/read-batch' && init?.method === 'POST') {
            return createMachineReadBatchResponseFixture(init.body, id => createPlainMachineRowFixture({ id,
                accountId: sharedGuestMachine && id === 'm1' ? 'guest-owner' : 'account-a',
                ...(sharedGuestMachine && id === 'm1' ? { machine: createMachineFixture({ id, isShared: true, access: {
                    custodian: { accountId: 'guest-owner', displayName: 'Guest owner' },
                    role: 'use', resourceMode: 'plain', accessState: 'ready',
                } }) } : {}),
            }));
        }
        const machineRead = /^\/v1\/machines\/(m1|controller)$/.exec(new URL(String(url)).pathname);
        if (machineRead) {
            const id = machineRead[1]!;
            return Response.json({ machine: createPlainMachineRowFixture({ id,
                accountId: sharedGuestMachine && id === 'm1' ? 'guest-owner' : 'account-a' }) });
        }
        const machineAccessRead = /^\/v1\/machines\/(m1|controller)\/access$/.exec(new URL(String(url)).pathname);
        if (machineAccessRead) {
            const custodian = machineAccessRead[1] === 'controller' && managedMachine
                ? { accountId: managedMachine.custodianAccountId, displayName: 'Controller owner' }
                : sharedGuestMachine && machineAccessRead[1] === 'm1'
                ? { accountId: 'guest-owner', displayName: 'Guest owner' }
                : { accountId: 'account-a', displayName: 'Account A' };
            const canManage = custodian.accountId === 'account-a';
            return Response.json({ machineId: machineAccessRead[1], custodian,
                access: { custodian, role: canManage ? 'manage' : 'use', resourceMode: 'plain', accessState: 'ready' },
                canManage, grants: [], ownDirectGrant: false, ownAccessSources: [],
            });
        }
        return await authoringHttp.handle(url, init);
    },
    configureSocket: (socket) => {
        configureConnectedServerSocketBoundary(socket);
        // Socket is the transport boundary; presence cleanup cannot write to a real unconnected engine.
        vi.spyOn(socket, 'emit').mockReturnValue(socket);
        vi.spyOn(socket, 'emitWithAck').mockImplementation(async (event, payload) => {
            if (event !== SOCKET_RPC_EVENTS.CALL) return { v: 1, ok: true, admittedSessionIds: [] };
            if (!payload || typeof payload !== 'object' || !('method' in payload)
                || typeof payload.method !== 'string' || !('params' in payload)) {
                throw new Error('Malformed daemon RPC');
            }
            const method = payload.method.slice(payload.method.indexOf(':') + 1);
            const consentResponse = await managedConsentRpc?.(method, payload.params);
            if (consentResponse) return consentResponse;
            if (method === RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT) {
                return { ok: true, result: createExistingSessionDirectoryPreflightResult(payload.params) };
            }
            projectionBoundaryRequests.push(method);
            if (method === ACTION_OPERATION_RPC_METHODS_V2.get && spawnOperationTerminal) {
                await spawnOperationTerminal.promise;
                return { ok: true, result: { kind: 'found', operation: {
                    version: 1, operationId: 'r71-accepted-launch', revision: 2,
                    actionId: 'session.spawn_new', state: 'failed', scope: { accountId: 'account-a', machineId: 'm1' },
                    title: 'Start Session', createdAt: 1, startedAt: 1, settledAt: 2, cancellation: 'supported',
                    error: { errorCode: 'target_unavailable', error: 'target_unavailable' },
                } } };
            }
            const deleteRead = payload.params as { operationId?: string; waitForTerminal?: true } | null;
            if (method === ACTION_OPERATION_RPC_METHODS_V2.get && managedMachine && deleteRead?.operationId === 'delete') {
                expect(deleteRead.waitForTerminal).toBe(true);
                if (!managedDeleteFailure) managedMachine = removedMachine(managedMachine);
                return { ok: true, result: { kind: 'found', operation: { version: 1, operationId: 'delete', revision: 2,
                    actionId: 'machines.managed.delete', state: managedDeleteFailure ? 'failed' : 'succeeded',
                    scope: { accountId: 'account-a', machineId: 'controller' }, title: 'Delete', createdAt: 1, startedAt: 1, settledAt: 2,
                    cancellation: 'unsupported', ...(managedDeleteFailure ? { error: { errorCode: managedDeleteFailure, error: managedDeleteFailure } } : {}) } } };
            }
            const stop = managedStop;
            if (stop && managedMachine && (method === ACTION_OPERATION_RPC_METHODS_V1.cancel || method === ACTION_OPERATION_RPC_METHODS_V2.get)) {
                if (method === ACTION_OPERATION_RPC_METHODS_V1.cancel) {
                    stop.requests.push(payload.params);
                    return { ok: true, result: { kind: stop.childSessionId ? 'unsupported' : 'requested' } };
                }
                const stopping = typeof payload.params === "object" && payload.params !== null && "waitForTerminal" in payload.params;
                if (stopping) await stop.settled.promise;
                if (stopping && stop.childSessionId) managedMachine = { ...managedMachine, enrolledMachineId: 'm1' };
                const state = !stopping ? 'running' : stop.childSessionId ? 'succeeded' : 'cancelled';
                return { ok: true, result: { kind: 'found', operation: { version: 1, operationId: 'bot-install', revision: stopping ? 2 : 1,
                    actionId: 'machines.managed.acquire', state, scope: { accountId: 'account-a', machineId: 'controller' }, title: 'Install',
                    createdAt: 1, startedAt: 1, cancellation: 'supported', ...(stopping ? { settledAt: 2 } : {}),
                    domainRef: { kind: 'managedMachine', id: managedMachine.id, resource: managedMachine.resource, controller: managedMachine.controller,
                        ...(stopping && stop.childSessionId ? { childSessionId: stop.childSessionId } : {}) } } } };
            }
            if (method === ACTION_OPERATION_RPC_METHODS_V2.get && managedMachine) {
                if (managedOperationUnreadable) return { ok: false, error: 'controller unreachable' };
                const { operationId, waitForTerminal } = payload.params as { operationId: string; waitForTerminal?: true };
                if (waitForTerminal) await managedOperationWait;
                if (managedFirstOperation && operationId === 'bot-install') return { ok: true, result: managedFirstOperation.kind === 'not_found' ? managedFirstOperation
                    : { kind: 'found', operation: { version: 1, operationId, revision: 2, actionId: 'machines.managed.acquire',
                        scope: { accountId: 'account-a', machineId: 'controller' }, title: 'Install', createdAt: 1, startedAt: 1,
                        cancellation: 'supported', ...managedFirstOperation } } };
                const failed = operationId === managedFailedOperationId;
                const state = failed ? 'failed' : managedOperationSettled ? 'succeeded' : 'running';
                if (managedOperationSettled) managedMachine = { ...managedMachine, enrolledMachineId: 'm1' };
                return { ok: true, result: { kind: 'found', operation: {
                    version: 1, operationId, revision: managedOperationSettled ? 2 : 1,
                    actionId: 'machines.managed.acquire', state,
                    scope: { accountId: 'account-a', machineId: 'controller' }, title: 'Install',
                    createdAt: 1, startedAt: 1, cancellation: 'supported',
                    ...(failed || managedOperationSettled ? { settledAt: 2 } : {}),
                    ...(failed ? { error: { errorCode: 'installation_failed', error: 'installation_failed' } } : {}),
                } } };
            }
            if (method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE) {
                return { ok: true, result: {
                    protocolVersion: 1,
                    projection: PluginProjectionV2Schema.parse({
                        v: 2, generation: 7, agentsById: {
                            [agentId]: { id: agentId, identity, title: 'Acme Review Provider', connectedAccounts: [connectedAccountDeclaration] },
                            codex: { id: 'codex', identity: { pluginId: 'happier.agent.codex', localId: 'codex' }, isBuiltIn: true,
                                providerRequirements: Object.values(BUNDLED_CANONICAL_AGENT_DECLARATIONS).find(agent => agent.identity.localId === 'codex')?.providerRequirements,
                                connectedAccounts: [{ purpose: 'primary', service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' } }] },
                        },
                        installedPackagesById: {}, actionsById: {},
                        resourcesById: {}, settingsById: {}, familiesById: {}, diagnostics: [],
                    }),
                } };
            }
            if (method === RPC_METHODS.SESSION_SPAWN_NEW) {
                spawnRequests.push(SessionSpawnNewInputV2Schema.parse(payload.params));
                return { ok: true, result: await spawnResult.promise };
            }
            return { ok: false, error: 'RPC method not found', errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND };
        });
    },
});

// Prepare after the transport harness installs its real-store boundary, before per-case bootstrap.
await import('@/sync/ops/actions/defaultActionExecutor');

async function readCurrentProjection() {
    const { clearDaemonMergedProjectionCacheForTests, loadDaemonMergedProjectionInputs,
        readCachedDaemonMergedProjectionCacheEntry } = await import('@/agents/backendCatalog/loadDaemonMergedProjectionInputs');
    const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
    const { storage } = await import('@/sync/domains/state/storageStore');
    storage.setState({ profileScope: { serverId: runtime.serverId, accountId: 'account-a' },
        profile: AccountProfileSchema.parse({ id: 'account-a' }) });
    storage.getState().applyMachines([createMachineFixture({ id: 'm1', storageMode: 'plain' })], true, { sourceServerId: runtime.serverId });
    clearDaemonMergedProjectionCacheForTests();
    const inputs = await loadDaemonMergedProjectionInputs({ sections: 'complete',
        machineId: 'm1', serverId: runtime.serverId,
        accountLifetime: captureActiveServerAccountScopeLifetime(),
    });
    const entry = readCachedDaemonMergedProjectionCacheEntry({ machineId: 'm1', serverId: runtime.serverId });
    if (entry?.kind !== 'ready') throw new Error(`Projection transport fixture: ${JSON.stringify({ entry, projectionBoundaryRequests })}`);
    expect({ entry, projectionBoundaryRequests }).toMatchObject({ entry: { kind: 'ready' } });
    expect(inputs?.mergedProviderProjectionById[agentId]?.identity).toEqual(identity);
    return inputs;
}

/**
 * A launch that carries a requester invocation (Team or Instructions authoring) is admitted by Home
 * custody before the Machine receives it, so the own Machine needs its installation key, a served
 * execution authorization and a receiver. Ordinary launches keep the incumbent socket route.
 */
async function serveOwnMachineSpawnAdmission() {
    if (managedActionHttp) return;
    const { SessionSpawnNewMachineActionInputV2Schema, admitSessionSpawnNewActionInputV2 } = await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2');
    managedActionHttp = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
        serverIdentityId: runtime.serverIdentityId, accountId: 'account-a', machineId: 'm1',
        actionId: 'session.spawn_new', tokenEpoch: 0, requesterInvocation: 'required',
        execute: async (input, { invocation }) => {
            spawnRequests.push(admitSessionSpawnNewActionInputV2(SessionSpawnNewMachineActionInputV2Schema.parse(input)));
            spawnConfirmations.push(invocation.presentUserConfirmation);
            // The Action wire carries the public sectionId projection; the UI owner reads it back to folderId.
            return projectSessionSpawnNewActionResultV1(await spawnResult.promise);
        },
    });
}

async function mount(inputs: DaemonMergedProjectionInputs | null,
    overrides: Partial<Parameters<typeof useCreateNewSession>[0]> = {},
    projectParams: (params: Parameters<typeof useCreateNewSession>[0]) => Parameters<typeof useCreateNewSession>[0] = params => params,
    throughCaller = false) {
    const { storage } = await import('@/sync/domains/state/storageStore');
    await serveOwnMachineSpawnAdmission();
    const { useCreateNewSession: owner } = await import('./useCreateNewSession');
    const { useNewSessionCreateSessionAction } = await import('./screenModel/useNewSessionCreateSessionAction');
    const machine = overrides.selectedMachine ?? createMachineFixture({ id: 'm1', storageMode: 'plain' });
    storage.getState().applyMachines([machine], true, { sourceServerId: runtime.serverId });
    if (managedMachine && !managedConsentHttp) storage.getState().applyMachines([createMachineFixture({ id: 'controller',
        isShared: managedMachine.custodianAccountId !== 'account-a', access: {
            custodian: { accountId: managedMachine.custodianAccountId, displayName: 'Controller owner' },
            role: 'manage', resourceMode: 'plain', accessState: 'ready',
        } }), machine], true, { sourceServerId: runtime.serverId });
    const params: Parameters<typeof useCreateNewSession>[0] = {
        launchIntentSignature: 'projection-currentness-launch-intent',
        router: { push: vi.fn(), replace: vi.fn() },
        selectedMachineId: machine.id, selectedPath: '/tmp', selectedMachine: machine,
        setIsCreating: vi.fn(), setIsResumeSupportChecking: vi.fn(),
        selectedProfileId: null, profileMap: new Map(),
        recentMachinePaths: [],
        agentType: agentId, staticAgentId: null, runtimeCarrierAgentId: agentId,
        backendTarget: agentTarget, spawnBackendTarget: spawnTarget,
        permissionMode: 'default', modelMode: 'default',
        promptStore: createNewSessionPromptStore(''), resumeSessionId: '', agentNewSessionOptions: null,
        machineEnvPresence: { isPreviewEnvSupported: false, isLoading: false, meta: {}, refreshedAt: null, refresh: () => {} },
        secretBindingsByProfileId: {}, selectedSecretIdByProfileIdByEnvVarName: {},
        resolveSavedSecretReference: (ref) => ({
            ref, kind: 'personal', status: 'temporarily_unavailable',
            entry: null, secret: null, revision: null, fingerprint: null,
        }),
        sessionOnlySecretValueByProfileIdByEnvVarName: {},
        selectedMachineCapabilities: null,
        targetServerId: runtime.serverId, allowedTargetServerIds: [runtime.serverId],
        draftScope: { serverId: runtime.serverId, accountId: 'account-a' },
        daemonMergedProjectionInputs: inputs,
        ...overrides,
    };
    const hook = await renderHook((input: Parameters<typeof useCreateNewSession>[0]) => {
        const projected = projectParams(input);
        if (!throughCaller) return owner(projected);
        const { authoringDraft, allowedTargetServerIds, ...callerParams } = projected;
        return useNewSessionCreateSessionAction({ ...callerParams, currentAuthoringDraft: authoringDraft,
            allowedTargetServerIds: allowedTargetServerIds ?? [], resolvedSettingsAllowedServerIds: [runtime.serverId] });
    }, { initialProps: params, wrapper: runtime.Wrapper });
    return { ...hook, params };
}

// Send admits synchronously; its public settlement observer owns completion.
function startCreation(hook: Awaited<ReturnType<typeof mount>>, options: HandleCreateSessionOptions): Promise<void> {
    const settled = createDeferred<void>();
    hook.getCurrent().handleCreateSession({
        ...options,
        onAfterCreatedSettled: value => {
            options.onAfterCreatedSettled?.(value);
            settled.resolve();
        },
    });
    return settled.promise;
}

async function createManagedDraft(archiveEffect: 'keep' | 'stop' | 'delete' = 'keep') {
        const { createManagedMachineSelectionDraft } = await import('@/sync/domains/state/newSessionManagedMachineDraft');
        const launch = { provider: { pluginId: 'custom.compute', localId: 'native' }, schemaVersion: 1, name: 'Guest', choices: {} };
        const controller = { machineId: 'controller', installationId: 'installation' };
        return createManagedMachineSelectionDraft({
            enrollmentIdentity: { kind: 'guestProcess', role: 'sandbox' },
            selection: { kind: 'one-off', homeId: runtime.serverIdentityId, launch, controller,
                retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
            receipt: { launch, controller, optionStatus: 'current', prerequisites: [],
                billing: { location: 'local', stoppedBilling: 'not-billed' },
                retentionCapabilities: { supportedIntents: ['start', 'stop', 'delete'] },
                retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
            archiveEffect,
        });
}

describe('shared guest Send through the screen action caller', () => {
    it('dispatches a brokered Team model without reading suppressed native Account defaults or passing settings', async () => {
        purposeRowForbidden = true;
        sharedGuestMachine = true;
        const inputs = await readCurrentProjection();
        const { SessionSpawnNewMachineActionInputV2Schema, admitSessionSpawnNewActionInputV2 } = await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2');
        managedActionHttp = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
            serverIdentityId: runtime.serverIdentityId, accountId: 'account-a', machineId: 'm1',
            custodian: { accountId: 'guest-owner', displayName: 'Guest owner' },
            accessClass: 'restricted', sessionStart: 'scoped', actionId: 'session.spawn_new', tokenEpoch: 0, requesterInvocation: 'optional',
            execute: async input => {
                spawnRequests.push(admitSessionSpawnNewActionInputV2(SessionSpawnNewMachineActionInputV2Schema.parse(input)));
                return projectSessionSpawnNewActionResultV1(await spawnResult.promise);
            },
        });
        const { buildNewSessionAuthoringDraftFromResolvedInputs } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
        const { useNewSessionConnectedServicesAgentOptions } = await import('./screenModel/useNewSessionConnectedServicesAgentOptions');
        const { applyConnectedAccountCatalogSnapshot } = await import('@/sync/store/settings/connectedAccountCatalogSnapshot');
        const { TeamCredentialResourceCatalogEntryV1Schema } = await import('@happier-dev/protocol/teams');
        const { SessionModelSelectionV2Schema, sessionModelSelectionV2TeamBindingIntent } = await import('@happier-dev/protocol/providers/selection/v2');
        const target = { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } as const;
        const targetKey = 'agent:happier.agent.codex/codex';
        const resource = TeamCredentialResourceCatalogEntryV1Schema.parse({
            id: 'shared-model', teamId: 'engineering', displayName: { content: { t: 'plain', v: 'Engineering models' }, recipientEnvelope: null, legacyPlaintext: true } satisfies PrivateLabelReadV1, resourceRevision: 2,
            readiness: { kind: 'available' }, recoveryAction: null, mayBroker: true, mayReceiveDirect: false,
            directMaterialState: 'never_delivered', sessionUsePolicy: 'personal_allowed', sourcePresentation: null,
            providerModels: [{ selection: { kind: 'team_credential_provider_model', teamId: 'engineering', resourceId: 'shared-model',
                expectedResourceRevision: 2, agentTargetKey: targetKey, modelId: 'gpt-5.6-luna', deliveryMode: 'brokered' },
                descriptor: { id: 'gpt-5.6-luna', name: 'GPT-5.6 Luna' }, availability: 'available', sourceRevision: 'source-2',
                application: { agentTargetKey: targetKey, implementationIdentity: { pluginId: 'happier.provider.openai', localId: 'openai' },
                    endpointTemplateId: 'responses', protocol: 'openai-responses' } }],
        });
        const { kind: _providerModelKind, ...model } = resource.providerModels[0]!.selection;
        const selection = { ...model, source: 'team_resource' as const };
        const modelSelection = SessionModelSelectionV2Schema.parse({ v: 2, updatedAt: 1, ref: selection });
        const teamBinding = sessionModelSelectionV2TeamBindingIntent(modelSelection);
        const statuses = new Map([['engineering:shared-model', { kind: 'current' as const }]]);
        const declaration = inputs?.mergedProviderProjectionById.codex;
        if (!declaration?.identity) throw new Error('Expected Codex Machine declaration');
        applyConnectedAccountCatalogSnapshot({ serverId: runtime.serverId, accountId: 'account-a' }, 'purposes',
            { status: 'unavailable', reason: 'forbidden' }, true);
        const draft = buildNewSessionAuthoringDraftFromResolvedInputs({ directory: '/home/member/workspace', prompt: 'Ready',
            agentTarget: target, modelSelection: modelSelection,
            teamCredentialBindings: [teamBinding], connectedServices: null });
        const hook = await mount(inputs, {
            selectedMachine: createMachineFixture({ id: 'm1', isShared: true, access: {
                custodian: { accountId: 'guest-owner', displayName: 'Guest owner' },
                role: 'use', resourceMode: 'plain', accessState: 'ready',
            } }),
            selectedPath: '/home/member/workspace', agentType: 'codex', staticAgentId: 'codex', runtimeCarrierAgentId: 'codex',
            backendTarget: target, spawnBackendTarget: target, authoringDraft: draft,
        }, params => {
            const connected = useNewSessionConnectedServicesAgentOptions({
                staticAgentId: 'codex', runtimeCarrierAgentId: 'codex', selectedMachineId: params.selectedMachineId,
                targetServerId: runtime.serverId, selectedBackendTargetKey: targetKey,
                connectedAccounts: declaration.connectedAccounts ?? undefined, agentIdentity: declaration.identity,
                modelSelection: selection, providerProjection: inputs?.pluginProjectionV2,
                teamCredentialResources: [resource], teamCredentialResourceStatusByKey: statuses,
                agentOptionState: null, settings: { connectedServicesDefaultProfileByServiceId: {} },
                router: params.router, setBackendNewSessionOptionStateByTargetKey() {},
            });
            return { ...params, agentNewSessionOptions: connected.agentNewSessionOptions,
                requireConnectedAccountDefaultsReady: connected.requireConnectedAccountDefaultsReady };
        }, true);
        try {
            spawnResult.resolve({ type: 'error', code: 'target_unavailable', retryable: false });
            const { Modal } = await import('@/modal');
            // The first start on another person's Machine asks once what its owner may see; this person presses Start.
            vi.mocked(Modal.alertAsync).mockImplementationOnce(async (_title, _body, buttons) => { buttons?.at(-1)?.onPress?.(); });
            await act(async () => { await startCreation(hook, {}); });
            expect(vi.mocked(Modal.alertAsync).mock.calls.map(([title]) => title)).toEqual([
                'machines.sharing.accessClass.scopedStartTitle(owner=Guest owner)']);
            expect(spawnRequests).toHaveLength(1);
            expect(spawnRequests[0]).toMatchObject({ teamCredentialBindings: [teamBinding] });
            expect(purposeRowReadCount).toBe(0);
        } finally { await hook.unmount(); }
    });
});

describe('useCreateNewSession (projection currentness admission)', () => {
    it.each(['Team currentness refresh', 'Team availability refresh', 'launch attempt persistence', 'Send composer flush', 'Send composer flush with retained attempt', 'Instructions materialization', 'Instructions edit during preparation', 'Instructions preparation with a new folder',
        'authored text edit', 'authored text edit without render', 'draft switch', 'draft deletion', 'Account scope change', 'Home change', 'unmount'] as const)(
        'respects admitted authored intent through %s during custody', async cause => {
        const { installWebLockManagerMock } = await import('@/auth/storage/tokenStorage.web.testHelpers');
        const { readSpawnAttemptCustodyState } = await import('@/sync/domains/session/spawn/spawnAttemptNonceStore');
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository, writeNewSessionInstructionsToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { getSessionDraftSnapshot, subscribeSessionDraft, resetSessionDraftRepositoryForTests, deleteSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { createNewSessionComposerDocumentOwner } = await import('@/components/sessions/composer/newSessionComposerDocumentOwner');
        const { buildNewSessionAuthoringDraftFromPersistedDraft } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
        const { composeConnectedServiceTeamCredentialBindingIntents } = await import('../modules/connectedServicesNewSessionBindings');
        const { applyTeamCredentialResourceCatalog, getTeamCredentialResourceCatalogSnapshot, subscribeTeamsSnapshots } = await import('@/sync/store/teams/teamsSnapshots');
        const { ConnectedServiceBindingsV2Schema } = await import('@happier-dev/protocol/connect/connected-service-bindings');
        const { captureNewSessionDraftLaunchCurrentness } = await import('../modules/newSessionDraftLifecycle');
        const inputs = await readCurrentProjection();
        const scope = { serverId: runtime.serverId, accountId: 'account-a' };
        const draftId = 'b2571c5a-d42d-4b87-8aa0-62021ff18170';
        const address = { kind: 'newSession', draftId } as const;
        const teamAddress = { serverId: runtime.serverId, teamId: 'team-launch' };
        const selection = { source: 'team_resource', resourceId: 'resource-launch', deliveryMode: 'brokered' } as const;
        const bindings = ConnectedServiceBindingsV2Schema.parse({ v: 2, bindingsByServiceId: { 'acme.review/auth': selection } });
        const resource: TeamCredentialResourceCatalogEntryV1 = { id: selection.resourceId, teamId: teamAddress.teamId, displayName: { content: { t: 'plain', v: 'Shared sign-in' }, recipientEnvelope: null, legacyPlaintext: true } satisfies PrivateLabelReadV1, sourceOwnerDisplayName: null, resourceRevision: 3,
            readiness: { kind: 'available' }, recoveryAction: null, mayBroker: true, mayReceiveDirect: false,
            directMaterialState: 'never_delivered', sessionUsePolicy: 'personal_allowed', providerModels: [],
            connectedServiceSelections: [selection], sourcePresentation: { kind: 'connected_service', service: connectedAccountDeclaration.service },
        };
        applyTeamCredentialResourceCatalog({ scope, address: teamAddress, resources: [resource], observedAt: 1 });
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: { input: 'Original prompt', selectedMachineId: 'm1', selectedPath: '/tmp',
            agentType: agentId, backendTarget: spawnTarget,
            selectedProfileId: null, selectedSecretId: null, permissionMode: 'default', acpSessionModeId: null,
            ...(cause.startsWith('Instructions') ? { instructionsDraft: { title: 'Launch instructions', markdown: 'Keep the authored requirements.' } } : {}), updatedAt: 1 } });
        if (cause === 'Instructions edit during preparation' || cause === 'Instructions preparation with a new folder') {
            instructionsCreateGate = createDeferred<void>();
            instructionsCreateReached = createDeferred<void>();
        }
        if (cause === 'Send composer flush with retained attempt') {
            captureNewSessionDraftLaunchCurrentness({ scope, draftId, launchUserAttemptId: 'obsolete-attempt' });
        }
        const composer = createNewSessionComposerDocumentOwner({ scope,
            ref: { kind: 'newSession', instanceId: draftId } });
        const promptStore = createNewSessionPromptStore('Original prompt');
        const initialDraft = readNewSessionDraftFromRepository({ scope, draftId });
        if (!initialDraft) throw new Error('Expected seeded launch draft');
        if (cause === 'Send composer flush with retained attempt') expect(initialDraft.launchUserAttemptId).toBe('obsolete-attempt');
        const legacySignatures: string[] = [];
        let currentSignature = '';
        let readCurrentSignature = () => currentSignature;
        let project: Parameters<typeof mount>[2];
        project = params => {
            const [, setCreating] = React.useState(false);
            React.useSyncExternalStore(listener => subscribeSessionDraft(scope, address, listener), () => getSessionDraftSnapshot(scope, address));
            const catalog = React.useSyncExternalStore(subscribeTeamsSnapshots, () => getTeamCredentialResourceCatalogSnapshot(scope, teamAddress));
            const persisted = readNewSessionDraftFromRepository({ scope, draftId }) ?? initialDraft;
            const [launchUserAttemptId, setLaunchUserAttemptId] = React.useState(persisted.launchUserAttemptId ?? null);
            React.useEffect(() => { setLaunchUserAttemptId(persisted.launchUserAttemptId ?? null); }, [persisted.launchUserAttemptId]);
            const teamCredentialBindings = composeConnectedServiceTeamCredentialBindingIntents({ consumer: identity,
                declarations: [connectedAccountDeclaration], bindings, resources: catalog?.data ?? [] });
            const draft = { ...buildNewSessionAuthoringDraftFromPersistedDraft(persisted), agentTarget,
                connectedServices: SessionAuthoringValueV1Schema.shape.connectedServices.parse(bindings),
                teamCredentialBindings: teamCredentialBindings.length > 0 ? teamCredentialBindings : undefined };
            const signatureInput = { draft, composerDocumentRevision: composer.read().revision, machineId: 'm1',
                managedMachineSelection: null, sourceContext: null, selectedSecretReferences: {}, targetServerId: params.targetServerId ?? null };
            const { composerDocumentRevision: _revision, ...intent } = signatureInput;
            const readLaunchIntentSignature = (preparedInstructions?: NewSessionPreparedInstructions) => {
                const live = readNewSessionDraftFromRepository({ scope, draftId }) ?? initialDraft;
                return buildNewSessionLaunchIntentSignature({ ...intent,
                    draft: { ...draft, instructionsDraft: live.instructionsDraft, promptStack: live.promptStack, ...preparedInstructions },
                    composerDocument: { ...composer.read().document, text: promptStore.getPrompt() } });
            };
            currentSignature = readLaunchIntentSignature();
            readCurrentSignature = readLaunchIntentSignature;
            legacySignatures.push(JSON.stringify(signatureInput));
            return { ...params, authoringDraft: draft, launchIntentSignature: currentSignature, readLaunchIntentSignature,
                launchUserAttemptId,
                setIsCreating: value => { params.setIsCreating(value); setCreating(value); },
                onLaunchUserAttemptIdChange: attemptId => {
                    setLaunchUserAttemptId(attemptId);
                    const retained = readNewSessionDraftFromRepository({ scope, draftId });
                    if (retained) writeNewSessionDraftToRepository({ scope, draftId, draft: { ...retained,
                        ...(attemptId ? { launchUserAttemptId: attemptId } : { launchUserAttemptId: undefined }), updatedAt: 2 } });
                } };
        };
        const hook = await mount(inputs, { draftId, promptStore }, project);
        if (cause.startsWith('Send composer flush')) promptStore.setPrompt('Text admitted by Send');
        const locks = installWebLockManagerMock();
        const request = navigator.locks.request.bind(navigator.locks);
        const custodyReached = createDeferred<void>();
        const releaseCustody = createDeferred<void>();
        let changed = false;
        let before = '';
        let after = '';
        let legacyBefore = '';
        let legacyAfter = '';
        const lockSpy = vi.spyOn(navigator.locks, 'request').mockImplementation(async (name, options, callback) => {
            const result = await request(name, options, callback);
            const custody = readSpawnAttemptCustodyState(scope);
            if (!changed && name.startsWith('happier:session-spawn-attempts-v2:') && custody.status === 'valid'
                && Object.values(custody.attempts).some(attempt => attempt.submissionState === 'submitted')) {
                changed = true;
                expect(spawnRequests).toEqual([]);
                before = currentSignature;
                legacyBefore = legacySignatures.at(-1)!;
                custodyReached.resolve();
                await releaseCustody.promise;
            }
            return result;
        });
        spawnResult.resolve({ type: 'error', code: 'target_unavailable', retryable: false });
        let send: Promise<void> | undefined;
        try {
            await act(async () => { send = startCreation(hook, { initialMessage: 'skip' }); });
            if (cause === 'Instructions edit during preparation') {
                await instructionsCreateReached!.promise;
                const edited = { title: 'Later instructions', markdown: 'Preserve this later edit.' };
                await act(async () => { writeNewSessionInstructionsToRepository({ scope, draftId, instructionsDraft: edited }); });
                instructionsCreateGate!.resolve();
                await act(async () => { await send; });
                expect(spawnRequests).toEqual([]);
                expect(readNewSessionDraftFromRepository({ scope, draftId })?.instructionsDraft).toEqual(edited);
                expect(hook.params.setIsCreating).toHaveBeenLastCalledWith(false);
                return;
            }
            if (cause === 'Instructions preparation with a new folder') {
                await instructionsCreateReached!.promise;
                await hook.rerender({ ...hook.params, selectedPath: '/another-folder' });
                instructionsCreateGate!.resolve();
                await act(async () => { await send; });
                expect(spawnRequests).toEqual([]);
                expect(hook.params.setIsCreating).toHaveBeenLastCalledWith(false);
                expect(hook.getCurrent()).toMatchObject({ launchPreparationFailure: 'target_changed' });
                expect(readNewSessionDraftFromRepository({ scope, draftId })?.input).toBe('Original prompt');
                return;
            }
            await custodyReached.promise;
            if (cause === 'unmount') await hook.unmount();
            else if (cause === 'draft switch') await hook.rerender({ ...hook.params, draftId: 'other-draft' });
            else if (cause === 'Account scope change') await hook.rerender({ ...hook.params, draftScope: { ...scope, accountId: 'account-b' } });
            else if (cause === 'Home change') await hook.rerender({ ...hook.params, targetServerId: 'other-home' });
            else if (cause === 'authored text edit without render') promptStore.setPrompt('Different work after Send');
            else await act(async () => {
                if (cause === 'draft deletion') {
                    expect(await deleteSessionDraft({ scope, address })).toBe(true);
                } else if (cause === 'authored text edit') {
                    promptStore.setPrompt('Different work after Send');
                    await hook.rerender(hook.params);
                } else if (cause === 'Team currentness refresh' || cause === 'Team availability refresh') {
                    applyTeamCredentialResourceCatalog({ scope, address: teamAddress,
                        resources: cause === 'Team availability refresh' ? [] : [resource], observedAt: 2, current: false });
                } else {
                    const retained = readNewSessionDraftFromRepository({ scope, draftId });
                    if (!retained) throw new Error('Expected launch-owned draft');
                    writeNewSessionDraftToRepository({ scope, draftId, draft: { ...retained, input: promptStore.getPrompt(), updatedAt: 3 } });
                }
            });
            after = readCurrentSignature();
            legacyAfter = legacySignatures.at(-1)!;
            releaseCustody.resolve();
            await act(async () => { await send; });
            expect(changed).toBe(true);
            const preserved = ['Team currentness refresh', 'Team availability refresh', 'launch attempt persistence', 'Send composer flush', 'Send composer flush with retained attempt', 'Instructions materialization'].includes(cause);
            if (preserved) {
                expect(legacyAfter === legacyBefore).toBe(cause === 'Team currentness refresh' || cause === 'launch attempt persistence' || cause === 'Instructions materialization');
                const original = JSON.parse(legacyBefore) as { draft: Record<string, unknown>; composerDocumentRevision: number };
                const refreshed = JSON.parse(legacyAfter) as typeof original;
                const changedDraftFields = Object.keys({ ...original.draft, ...refreshed.draft }).filter(key =>
                    JSON.stringify(original.draft[key]) !== JSON.stringify(refreshed.draft[key])).sort();
                expect(changedDraftFields).toEqual(cause === 'Team availability refresh' ? ['teamCredentialBindings']
                    : cause.startsWith('Send composer flush') ? ['displayText', 'prompt'] : []);
                expect(original.composerDocumentRevision !== refreshed.composerDocumentRevision).toBe(cause.startsWith('Send composer flush'));
                expect(before).toBe(after);
            }
            const { Modal } = await import('@/modal');
            expect(spawnRequests, JSON.stringify({ alerts: vi.mocked(Modal.alert).mock.calls, projectionBoundaryRequests }))
                .toHaveLength(preserved ? 1 : 0);
            if (cause === 'Send composer flush with retained attempt') {
                const { buildManualSessionCreationKey } = await import('@/sync/ops/actions/sessionSpawnNewAction');
                expect(spawnRequests[0].creationKey).not.toBe(buildManualSessionCreationKey('obsolete-attempt'));
            }
            if (cause !== 'unmount') expect(hook.params.setIsCreating).toHaveBeenLastCalledWith(false);
            expect(readSpawnAttemptCustodyState(scope)).toEqual({ status: 'missing' });
        } finally { instructionsCreateGate?.resolve(); releaseCustody.resolve(); await send; lockSpy.mockRestore(); locks.restore(); await hook.unmount(); resetSessionDraftRepositoryForTests(); }
    });
    it.each(['refresh', 'retire'] as const)('settles a launch when its captured Account changes during custody: %s', async change => {
        const { installWebLockManagerMock } = await import('@/auth/storage/tokenStorage.web.testHelpers');
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const { readSpawnAttemptCustodyState } = await import('@/sync/domains/session/spawn/spawnAttemptNonceStore');
        const { Modal } = await import('@/modal');
        const attempts: Array<NewSessionLaunchAttempt | null> = [];
        const settlements: unknown[] = [];
        const scope = { serverId: runtime.serverId, accountId: 'account-a' };
        const hook = await mount(await readCurrentProjection(), {
            onLaunchAttemptChange: attempt => { attempts.push(attempt); },
        });
        hook.params.promptStore.setPrompt('Keep this launch draft');
        const locks = installWebLockManagerMock();
        const request = navigator.locks.request.bind(navigator.locks);
        let changed = false;
        const lockSpy = vi.spyOn(navigator.locks, 'request').mockImplementation(async (name, options, callback) => {
            const result = await request(name, options, callback);
            const state = readSpawnAttemptCustodyState(scope);
            if (!changed && name.startsWith('happier:session-spawn-attempts-v2:')
                && state.status === 'valid' && Object.values(state.attempts).some(attempt => attempt.submissionState === 'submitted')) {
                changed = true;
                expect(attempts.at(-1)).toMatchObject({ status: 'spawning', createdSessionId: null });
                expect(hook.params.setIsCreating).toHaveBeenLastCalledWith(true);
                expect(spawnRequests).toEqual([]);
                if (change === 'refresh') {
                    const token = `e30.${Buffer.from(JSON.stringify({ sub: 'account-a', sid: 'sign-in-a', tokenEpoch: 0, jti: 'refreshed',
                        provenance: AuthTokenProvenanceSchema.parse({ v: 1, kind: 'account', authority: 'present_user' }),
                    })).toString('base64url')}.signature`;
                    expect(await TokenStorage.setCredentialsForServerUrl('https://session-pane.test', { serverId: runtime.serverId }, { token })).toBe(true);
                } else {
                    await TokenStorage.removeCredentialsForServerUrl('https://session-pane.test', { serverId: runtime.serverId });
                }
            }
            return result;
        });
        const alert = vi.mocked(Modal.alert);
        alert.mockClear();
        // A wrongly admitted request still settles; it cannot leave this regression hanging.
        spawnResult.resolve({ type: 'error', code: 'target_unavailable', retryable: false });
        try {
            await act(async () => { await startCreation(hook, { onAfterCreatedSettled: value => { settlements.push(value); } }); });
            expect(changed).toBe(true);
            expect({ dispatches: spawnRequests.length, attempt: attempts.at(-1)?.status ?? null,
                creating: vi.mocked(hook.params.setIsCreating).mock.calls.at(-1)?.[0] }).toEqual({
                dispatches: change === 'refresh' ? 1 : 0, attempt: null, creating: false,
            });
            expect(readSpawnAttemptCustodyState(scope)).toEqual({ status: 'missing' });
            expect(settlements).toEqual([{ status: 'rejected' }]);
            // Said above the composer while it is still this Account's; after a sign-out only a dialog can.
            expect(alert.mock.calls.length > 0 || hook.getCurrent().startFailureLine !== null).toBe(true);
            expect(hook.params.promptStore.getPrompt()).toBe('Keep this launch draft');
        } finally {
            alert.mockClear(); lockSpy.mockRestore(); locks.restore(); await hook.unmount();
        }
    });
    it.each(['Send and start another', 'Start another pressed during launch'] as const)('keeps launching behind a fresh draft after %s', async (entry) => {
        const { installWebLockManagerMock } = await import('@/auth/storage/tokenStorage.web.testHelpers');
        const { readSpawnAttemptCustodyState } = await import('@/sync/domains/session/spawn/spawnAttemptNonceStore');
        const { newSessionBackgroundLaunches } = await import('../modules/newSessionBackgroundLaunches');
        const { Modal } = await import('@/modal');
        newSessionBackgroundLaunches.resetForTests();
        const onStartAnother = vi.fn();
        const inputs = await readCurrentProjection();
        const hook = await mount(inputs, { onStartAnother });
        spawnOperationTerminal = createDeferred<void>();
        const locks = installWebLockManagerMock();
        const request = navigator.locks.request.bind(navigator.locks);
        const custodyReached = createDeferred<void>();
        const releaseCustody = createDeferred<void>();
        let reached = false;
        const lockSpy = vi.spyOn(navigator.locks, 'request').mockImplementation(async (name, options, callback) => {
            const result = await request(name, options, callback);
            const custody = readSpawnAttemptCustodyState({ serverId: runtime.serverId, accountId: 'account-a' });
            if (!reached && name.startsWith('happier:session-spawn-attempts-v2:') && custody.status === 'valid'
                && Object.values(custody.attempts).some(attempt => attempt.submissionState === 'submitted')) {
                reached = true;
                expect(spawnRequests).toEqual([]);
                custodyReached.resolve();
                await releaseCustody.promise;
            }
            return result;
        });
        const alert = vi.mocked(Modal.alert);
        alert.mockClear();
        let send: Promise<void> | undefined;
        try {
            await act(async () => {
                send = startCreation(hook, { initialMessage: 'skip',
                    ...(entry === 'Send and start another' ? { afterSend: 'startAnother' as const } : {}) });
            });
            if (entry === 'Start another pressed during launch') hook.getCurrent().handOffLaunchToBackground();
            await custodyReached.promise;
            if (entry === 'Send and start another') {
                expect(onStartAnother).not.toHaveBeenCalled();
                expect(newSessionBackgroundLaunches.read().starting).toBe(0);
                releaseCustody.resolve();
                spawnResult.resolve({ type: 'pending', outcome: 'accepted', retryWithSameCreationKey: true,
                    operation: { serverId: runtime.serverId, machineId: 'm1', operationId: 'r71-accepted-launch' } });
                await vi.waitFor(() => expect(onStartAnother).toHaveBeenCalledTimes(1));
            }
            expect(newSessionBackgroundLaunches.read().starting).toBe(1);
            await hook.unmount();
            releaseCustody.resolve();
            spawnResult.resolve({ type: 'pending', outcome: 'accepted', retryWithSameCreationKey: true,
                operation: { serverId: runtime.serverId, machineId: 'm1', operationId: 'r71-accepted-launch' } });
            spawnOperationTerminal.resolve();
            await act(async () => { await send; });
            expect(spawnRequests).toHaveLength(1);
            expect(alert).not.toHaveBeenCalled();
            expect(newSessionBackgroundLaunches.read()).toEqual({
                starting: 0,
                latest: expect.objectContaining({ kind: 'failed', message: expect.any(String) }),
            });
        } finally {
            releaseCustody.resolve();
            spawnResult.resolve({ type: 'error', code: 'target_unavailable', retryable: false });
            spawnOperationTerminal.resolve();
            await send;
            lockSpy.mockRestore();
            locks.restore();
            await hook.unmount();
            newSessionBackgroundLaunches.resetForTests();
        }
    });

    it.each(['Send and start another', 'Start another during preparation', 'refused Send'] as const)(
        'keeps a ready Connected Account launch and its draft continuous after %s', async entry => {
        const { storage } = await import('@/sync/domains/state/storageStore');
        const { applyConnectedAccountCatalogSnapshot, getConnectedAccountCatalogValue } = await import('@/sync/store/settings/connectedAccountCatalogSnapshot');
        const { useNewSessionConnectedServices } = await import('../modules/useNewSessionConnectedServices');
        const { newSessionBackgroundLaunches } = await import('../modules/newSessionBackgroundLaunches');
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { buildNewSessionAuthoringDraftFromPersistedDraft } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
        const scope = { serverId: runtime.serverId, accountId: 'account-a' };
        const inputs = await readCurrentProjection();
        const declarations = inputs?.mergedProviderProjectionById[agentId]?.connectedAccounts;
        if (!declarations) throw new Error('Expected projected Connected Account purpose');
        applyConnectedAccountCatalogSnapshot(scope, 'purposes', { status: 'ready', revision: 1,
            record: { key: 'purposes', value: { v: 1, bindings: [] } } }, true);
        const draftId = `r71-connected-handoff-${entry}`;
        const instructionsDraft = { title: 'Launch instructions', markdown: 'Keep the submitted choices.' };
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
            input: 'Keep the submitted prompt', instructionsDraft, selectedMachineId: 'm1', selectedPath: '/tmp',
            targetServerId: runtime.serverId, selectedProfileId: null, selectedSecretId: null,
            agentType: agentId, agentTarget, permissionMode: 'default', acpSessionModeId: null, updatedAt: 1,
        } });
        const draft = readNewSessionDraftFromRepository({ scope, draftId });
        if (!draft) throw new Error('Expected submitted handoff draft');
        if (entry === 'Start another during preparation') {
            instructionsCreateGate = createDeferred<void>();
            instructionsCreateReached = createDeferred<void>();
        }
        newSessionBackgroundLaunches.resetForTests();
        let hook: Awaited<ReturnType<typeof mount>>;
        let unmount: Promise<void> | undefined;
        const onStartAnother = vi.fn(() => { unmount = hook.unmount(); });
        hook = await mount(inputs, { draftId, onStartAnother,
            promptStore: createNewSessionPromptStore(draft.input),
            authoringDraft: buildNewSessionAuthoringDraftFromPersistedDraft(draft),
            getInstructionsDraft: () => instructionsDraft,
        }, params => {
            const connected = useNewSessionConnectedServices({
                agentCore: null, defaultAuthAgentId: agentId, defaultAuthConsumer: identity, connectedAccounts: declarations,
                agentOptionState: null, settings: storage.getState().settings,
                targetServerId: runtime.serverId, router: params.router, setAgentOptionStateForCurrentAgent() {},
            });
            return { ...params, requireConnectedAccountDefaultsReady: connected.requireConnectedAccountDefaultsReady };
        });
        if (entry === 'refused Send') spawnResult.resolve({ type: 'error', code: 'permission_denied', retryable: false });
        else {
            spawnOperationTerminal = createDeferred<void>();
            spawnResult.resolve({ type: 'pending', outcome: 'accepted', retryWithSameCreationKey: true,
                operation: { serverId: runtime.serverId, machineId: 'm1', operationId: 'r71-accepted-launch' } });
        }
        let send: Promise<void> | undefined;
        try {
            await act(async () => { send = startCreation(hook, { initialMessage: 'skip',
                afterSend: entry === 'Start another during preparation' ? 'open' : 'startAnother' }); });
            if (entry === 'Start another during preparation') {
                await instructionsCreateReached?.promise;
                hook.getCurrent().handOffLaunchToBackground();
                await hook.unmount();
                instructionsCreateGate?.resolve();
            }
            if (entry === 'Send and start another') await vi.waitFor(() => expect(onStartAnother).toHaveBeenCalledTimes(1));
            spawnOperationTerminal?.resolve();
            await act(async () => { await send; });
            await unmount;
            expect(getConnectedAccountCatalogValue(scope, 'purposes')).toMatchObject({ status: 'ready' });
            expect(spawnRequests).toHaveLength(1);
            expect(onStartAnother).toHaveBeenCalledTimes(entry === 'Send and start another' ? 1 : 0);
            if (entry === 'refused Send') {
                expect(hook.params.promptStore.getPrompt()).toBe(draft.input);
                expect(readNewSessionDraftFromRepository({ scope, draftId })).toMatchObject({
                    input: draft.input, selectedMachineId: 'm1', agentType: draft.agentType, agentTarget,
                });
                expect(newSessionBackgroundLaunches.read()).toEqual({ starting: 0, latest: null });
            } else expect(newSessionBackgroundLaunches.read()).toMatchObject({ starting: 0, latest: { kind: 'failed' } });
        } finally {
            instructionsCreateGate?.resolve();
            spawnOperationTerminal?.resolve();
            await send;
            await hook.unmount();
            newSessionBackgroundLaunches.resetForTests();
        }
    });

    it('keeps a retained managed draft readable before its Account scope and operation hydrate', async () => {
        const selection = await createManagedDraft();
        const hook = await mount(null, {
            managedMachineSelection: selection,
            managedMachineAcquisition: { requestId: 'retained-send', selection: selection.selection,
                managedId: 'paid', operation: { operationId: 'not-yet-hydrated' } },
            draftScope: undefined, targetAccountScope: undefined,
        });
        try {
            expect(hook.getCurrent().managedMachineCreationProgress).toEqual({ kind: 'idle' });
            expect(managedAcquireRequests).toEqual([]);
            expect(spawnRequests).toEqual([]);
        } finally { await hook.unmount(); }
    });
    it('sends the reopened connected selection after configuration seeding and a controlled editor change', async () => {
        const inputs = await readCurrentProjection();
        const scope = { serverId: runtime.serverId, accountId: 'account-a' };
        const targetKey = `agent:${agentId}`;
        const serviceId = 'acme.review/auth';
        const { ConnectedServiceBindingsV2Schema } = await import('@happier-dev/protocol/connect/connected-service-bindings');
        const { buildNewSessionConfigurationDraft } = await import('@/components/sessions/authoring/draft/sessionConfigurationSeed');
        const { seedNewSessionDraftV1 } = await import('../newSessionDraftSeed');
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { resetSessionDraftRepositoryForTests, flushSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { buildNewSessionAuthoringDraftFromPersistedDraft, buildNewSessionAuthoringDraftFromResolvedInputs,
            buildNewSessionTempDataFromAuthoringDraft } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
        const { useNewSessionConnectedServicesAgentOptions } = await import('./screenModel/useNewSessionConnectedServicesAgentOptions');
        const { storage } = await import('@/sync/domains/state/storageStore');
        const declarations = inputs?.mergedProviderProjectionById[agentId]?.connectedAccounts;
        if (!declarations) throw new Error('Expected admitted Machine Agent declarations');
        storage.setState({ profile: AccountProfileSchema.parse({ id: scope.accountId,
            connectedAccountsV4: ['seed-account', 'editor-account'].map(accountId => ({
                revisionSemantics: 'revisioned', credentialRevision: `csr_${'a'.repeat(22)}`,
                ref: { service: connectedAccountDeclaration.service, accountId }, status: 'connected',
                authenticationModeId: 'manual', configurationReady: true, configurationRevision: null,
                kind: 'token', scopes: [], displayName: accountId,
            })),
        }) });
        const seededBindings = ConnectedServiceBindingsV2Schema.parse({ v: 2, bindingsByServiceId: {
            [serviceId]: { source: 'connected', selection: 'profile', profileId: 'seed-account' },
        } });
        // Configuration handoffs share this producer with existing-Session seeding;
        // installed Agent identity comes from authored targets, not arbitrary metadata.
        const configuration = buildNewSessionTempDataFromAuthoringDraft({
            draft: buildNewSessionAuthoringDraftFromResolvedInputs({
                directory: '/tmp', prompt: '', agentTarget,
                connectedServices: SessionAuthoringValueV1Schema.shape.connectedServices.parse(seededBindings),
            }), machineId: 'm1',
        });
        const draftId = seedNewSessionDraftV1({ scope, createDraftId: () => '6bf41279-7890-4da1-b94a-037a176c1975',
            seed: { prompt: { text: 'Keep my connected selection', mode: 'replace' },
                placement: { kind: 'exactTarget', serverId: scope.serverId, machineId: 'm1', directory: '/tmp' } },
            configurationDraft: buildNewSessionConfigurationDraft(configuration),
        });
        if (!draftId) throw new Error('Expected seeded draft');
        const seeded = readNewSessionDraftFromRepository({ scope, draftId });
        if (!seeded) throw new Error('Expected repository seed');
        expect(ConnectedServiceBindingsV2Schema.parse(seeded.backendNewSessionOptionStateByTargetKey?.[targetKey]?.connectedServices)).toEqual(seededBindings);
        const editor = await renderHook(() => {
            const [options, setOptions] = React.useState(seeded.backendNewSessionOptionStateByTargetKey ?? {});
            return { options, ...useNewSessionConnectedServicesAgentOptions({
                runtimeCarrierAgentId: agentId, selectedMachineId: 'm1', targetServerId: runtime.serverId,
                selectedBackendTargetKey: targetKey, connectedAccounts: declarations, agentIdentity: identity,
                agentOptionState: options[targetKey] ?? null, settings: storage.getState().settings,
                router: { push() {} }, setBackendNewSessionOptionStateByTargetKey: setOptions,
            }) };
        }, { wrapper: runtime.Wrapper });
        let sendHook: Awaited<ReturnType<typeof mount>> | undefined;
        let reopenedEditor: { unmount: () => Promise<void> } | undefined;
        try {
            expect(editor.getCurrent().connectedServicesBindingsPayload).toEqual(seededBindings);
            const popover = editor.getCurrent().connectedServicesAuthChip?.collapsedContentPopover;
            if (!popover || typeof popover.renderContent !== 'function') throw new Error('Expected real connected selection popover');
            const selection = popover.renderContent({ requestClose() {}, maxHeight: 420 }) as React.ReactElement<NewSessionConnectedServicesSelectionContentProps>;
            await act(async () => { await selection.props.setBindingForService(serviceId,
                { source: 'connected', selection: 'profile', profileId: 'editor-account' }); });
            const editedBindings = ConnectedServiceBindingsV2Schema.parse(editor.getCurrent().connectedServicesBindingsPayload);
            expect(editedBindings.bindingsByServiceId[serviceId]).toEqual({ source: 'connected', selection: 'profile', profileId: 'editor-account' });
            writeNewSessionDraftToRepository({ scope, draftId, draft: { ...seeded,
                backendNewSessionOptionStateByTargetKey: editor.getCurrent().options } });
            await flushSessionDraft({ scope, address: { kind: 'newSession', draftId } });
            resetSessionDraftRepositoryForTests();
            const reopened = readNewSessionDraftFromRepository({ scope, draftId });
            if (!reopened) throw new Error('Expected retained editor draft');
            const authoringDraft = buildNewSessionAuthoringDraftFromPersistedDraft(reopened);
            expect(ConnectedServiceBindingsV2Schema.parse(authoringDraft.connectedServices)).toEqual(editedBindings);
            const recoveredOptions = reopened.backendNewSessionOptionStateByTargetKey ?? {};
            const recovered = await renderHook(() => useNewSessionConnectedServicesAgentOptions({
                runtimeCarrierAgentId: agentId, selectedMachineId: 'm1', targetServerId: runtime.serverId,
                selectedBackendTargetKey: targetKey, connectedAccounts: declarations, agentIdentity: identity,
                agentOptionState: recoveredOptions[targetKey] ?? null, settings: storage.getState().settings,
                router: { push() {} }, setBackendNewSessionOptionStateByTargetKey() {},
            }), { wrapper: runtime.Wrapper });
            reopenedEditor = recovered;
            expect(recovered.getCurrent().connectedServicesBindingsPayload).toEqual(editedBindings);
            expect(recovered.getCurrent().agentNewSessionOptions).toMatchObject({ connectedServices: editedBindings });
            sendHook = await mount(inputs, { authoringDraft,
                agentNewSessionOptions: recovered.getCurrent().agentNewSessionOptions,
                promptStore: createNewSessionPromptStore(reopened.input),
                requireConnectedAccountDefaultsReady: recovered.getCurrent().requireConnectedAccountDefaultsReady,
            });
            let send: Promise<void> | undefined;
            await act(async () => { send = startCreation(sendHook!, { initialMessage: 'skip' }); });
            await vi.waitFor(() => expect(spawnRequests).toHaveLength(1));
            // The transport parses the real Send producer with the daemon's exact strict schema.
            expect(spawnRequests[0]).toMatchObject({ agentTarget, connectedServices: editedBindings,
                executionTarget: { serverId: runtime.serverId, machineId: 'm1' } });
            spawnResult.resolve(SessionSpawnNewResultV1Schema.parse({ type: 'success', disposition: 'created', sessionId: 'created-session',
                executionTarget: { serverId: runtime.serverId, machineId: 'm1' },
                organizationPlacement: { folderId: null, tagIds: [] }, initialInput: { status: 'notRequested' } }));
            await act(async () => { await send; });
        } finally {
            await sendHook?.unmount();
            await reopenedEditor?.unmount();
            await editor.unmount();
            resetSessionDraftRepositoryForTests();
        }
    });
    it.each([false, true])('submits only the reviewed creation to managed admission when requested (createOnly=%s)', async (managedMachineOnly) => {
        const { Modal } = await import('@/modal');
        const selection = await createManagedDraft();
        managedActionHttp = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
            serverIdentityId: runtime.serverIdentityId, accountId: 'account-a', machineId: 'controller',
            installationId: 'installation', actionId: 'machines.managed.acquire', tokenEpoch: 0,
            execute: input => { managedAcquireRequests.push(input); return null; },
            failure: () => ({ errorCode: 'policy_denied_field', error: 'policy_denied_field' }),
        });
        const { buildNewSessionAuthoringDraftFromResolvedInputs } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
        const authoringDraft = buildNewSessionAuthoringDraftFromResolvedInputs({ directory: '/tmp', prompt: 'Submitted work',
            agentTarget, profileId: 'review-profile', permissionMode: 'read-only', sessionName: 'Submitted Session',
            connectedServices: null, sessionConfigOptionOverrides: buildAcpConfigOptionOverridesV1({
                updatedAt: 23, overrides: { reasoning_effort: { value: 'high', updatedAt: 23 } },
            }) });
        managedDeleteSettings = ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'machines.managed.acquire': ['ui'] } });
        const { storage } = await import('@/sync/domains/state/storageStore');
        storage.getState().applySettingsForScope({ serverId: runtime.serverId, accountId: 'account-a' },
            { ...storage.getState().settings, actionsSettingsV1: managedDeleteSettings }, 1);
        const hook = await mount(null, { managedMachineSelection: selection, authoringDraft,
            selectedMachineId: null, selectedMachine: null, permissionMode: 'read-only', launchUserAttemptId: 'fresh-send',
            promptStore: createNewSessionPromptStore('Submitted work'),
            ...(managedMachineOnly ? { agentType: 'claude', backendTarget: { kind: 'agent' as const,
                identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } } : {}),
            onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled: async () => { throw new Error('unexpected_enrollment'); } });
        try {
            await act(async () => { await hook.getCurrent().handleCreateSession({ managedMachineOnly }); });
            expect(managedAcquireRequests).toHaveLength(1);
            if (managedMachineOnly) expect(managedAcquireRequests[0]).not.toHaveProperty('agentStart');
            else expect(managedAcquireRequests[0]).toMatchObject({ selection: selection.selection, agentStart: {
                title: 'Submitted Session', agentTarget, profileId: 'review-profile', permissionMode: 'read-only',
                initialInput: { text: 'Submitted work' },
                configuration: { options: { reasoning_effort: { value: 'high', updatedAtMs: 23 } } },
            } });
            expect(managedAcquireRequests[0]).not.toHaveProperty('agentStart.executionTarget');
            expect(spawnRequests).toEqual([]);
            expect(hook.params.promptStore.getPrompt()).toBe('Submitted work');
            if (managedMachineOnly) expect(Modal.confirm).not.toHaveBeenCalled();
            expect(hook.getCurrent().managedMachineCreationProgress).toMatchObject({ kind: 'failed', code: 'policy_denied_field' });
        } finally { await hook.unmount(); }
    });
    it.each(['none', 'review-profile'])('starts the Agent shown in the composer on a new computer, unless a start profile chooses it (%s)', async (profileId) => {
        const selection = await createManagedDraft();
        managedActionHttp = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
            serverIdentityId: runtime.serverIdentityId, accountId: 'account-a', machineId: 'controller',
            installationId: 'installation', actionId: 'machines.managed.acquire', tokenEpoch: 0,
            execute: input => { managedAcquireRequests.push(input); return null; },
            failure: () => ({ errorCode: 'policy_denied_field', error: 'policy_denied_field' }),
        });
        const { buildNewSessionAuthoringDraftFromResolvedInputs } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
        const starts = profileId === 'none' ? '' : profileId;
        // The last used Agent is on screen; nobody picked it for this draft.
        const authoringDraft = buildNewSessionAuthoringDraftFromResolvedInputs({ directory: '/tmp', prompt: 'Submitted work',
            agentTarget: null, profileId: starts, permissionMode: 'default', connectedServices: null });
        const hook = await mount(null, { managedMachineSelection: selection, authoringDraft,
            selectedMachineId: null, selectedMachine: null, launchUserAttemptId: 'shown-agent', selectedProfileId: starts || null,
            startDefaultsLeaveOpen: { agent: !starts, model: !starts },
            promptStore: createNewSessionPromptStore('Submitted work'),
            onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled: async () => { throw new Error('unexpected_enrollment'); } });
        try {
            await act(async () => { await hook.getCurrent().handleCreateSession(); });
            expect(managedAcquireRequests).toHaveLength(1);
            if (starts) expect(managedAcquireRequests[0]).not.toHaveProperty('agentStart.agentTarget');
            else expect(managedAcquireRequests[0]).toMatchObject({ agentStart: { agentTarget } });
        } finally { await hook.unmount(); }
    });
    it.each([
        { made: 'its controller', reload: 'before its request was answered', later: null },
        { made: 'its controller', reload: 'after the Session started', later: null },
        { made: 'its controller', reload: 'before its request was answered', later: 'Written after Send' },
        { made: 'the Home', reload: 'while the Home still worked', later: null, disk: 'commit' },
        { made: 'the Home', reload: 'while the Home still worked', later: null, disk: 'abort' },
        { made: 'the Home', reload: 'while the Home still worked', later: null, stopped: 'cancel before inventory' },
        { made: 'the Home', reload: 'while the Home still worked', later: null, stopped: 'cancel after inventory' },
        { made: 'the Home', reload: 'after the Session started', later: null, pressedAgain: true },
        { made: 'the Home', reload: 'after the Session started', later: 'Written after Send', pressedAgain: true },
        { made: 'the Home', reload: 'after the Session started', later: null, pressedAgain: true, arrived: false },
        { made: 'the Home', reload: 'while the Home still worked', later: null, stopped: 'failure' },
        { made: 'the Home', reload: 'after the Session started', later: 'Written after Send' },
        { made: 'its controller', reload: 'before its request was answered', later: null, deleted: 'before the answer' },
        { made: 'the Home', reload: 'while the Home still worked', later: null, deleted: 'before the answer' },
        { made: 'the Home', reload: 'after the Session started', later: null, deleted: 'while its Session is looked up' },
        { made: 'its controller', reload: 'before its request was answered', later: null, arrived: false },
        { made: 'the Home', reload: 'after the Session started', later: null, arrived: false },
    ])('settles the draft of a start on a computer made by $made after a reload $reload (newer text: $later, deleted: $deleted, stopped: $stopped, first message arrived: $arrived, disk: $disk, pressed again: $pressedAgain)', async ({ made, reload, later, deleted, stopped, arrived = true, disk, pressedAgain = false }) => {
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { deleteSessionDraft, flushSessionDraft, flushSessionDraftLocally, getSessionComposerDraftSnapshot, listNewSessionDraftProjections, reloadSessionDraftFromLocalPersistence,
            resetSessionDraftRepositoryForTests, writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
        const { buildNewSessionAuthoringDraftFromResolvedInputs } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
        const { writeNewSessionAttachmentDrafts } = await import('../attachments/newSessionAttachmentDraftStore');
        const { resolveNewSessionDraftAttachmentFlowId } = await import('../attachments/newSessionDraftAttachmentFlowId');
        const { clearAttachmentDraftsForKey, flushAttachmentDraftsForKey, getAttachmentDraftsSnapshotForKey, loadAttachmentDraftsForKey } = await import('@/components/sessions/attachments/attachmentDraftMemoryStore');
        const { sessionAttachmentDraftKey, resolveSessionAttachmentDraftScope } = await import('@/components/sessions/attachments/sessionAttachmentDraftStore');
        const { useNewSessionActionOperationReconciliation } = await import('./screenModel/useNewSessionActionOperationReconciliation');
        const { actionOperationStore } = await import('@/sync/domains/actionOperations/actionOperationStore');
        const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
        const { listBrowserRecords, openBrowserRecordDatabase } = await import('@/sync/domains/state/browserRecordStorage');
        const scope = { serverId: runtime.serverId, accountId: 'account-a' };
        const draftId = '0d0a6f0e-7f0c-4a7b-9a51-54a3a4a4c001';
        const address = { kind: 'newSession', draftId } as const;
        const home = made === 'the Home';
        const ordinary = await createManagedDraft();
        const { launch, controller, ...facts } = ordinary.receipt;
        const preset = { id: 'guest-preset', revision: 1, homeId: runtime.serverIdentityId };
        const content = { t: 'plain' as const, v: { v: 1 as const, name: launch.name, launch } };
        const { createManagedMachineSelectionDraft } = await import('@/sync/domains/state/newSessionManagedMachineDraft');
        const selection = home ? createManagedMachineSelectionDraft({
            selection: { kind: 'preset', ...preset }, receipt: { ...facts, launch },
            presetContentOverride: { content },
            presetOrigin: { ...preset, homeCreates: true }, archiveEffect: 'keep',
        }) : ordinary;
        const draft = () => readNewSessionDraftFromRepository({ scope, draftId });
        const input = { selectedMachineId: null, selectedPath: '/tmp', selectedProfileId: null, selectedSecretId: null, agentType: agentId,
            permissionMode: 'default', acpSessionModeId: null, managedMachineSelection: selection } as const;
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'userEdit', draft: { ...input, input: 'Submitted work', updatedAt: 1 } });
        let committed = false;
        let aborted = false;
        let durableBeforeAdmission: boolean | undefined;
        const readStoredDraft = async () => [...(await listBrowserRecords('session-drafts-repository-v1:')).values()]
            .find(value => value.includes(draftId));
        if (disk) {
            await flushSessionDraftLocally({ scope, address });
            const storedBeforeSend = await readStoredDraft();
            expect(storedBeforeSend).toContain('Submitted work');
            expect(storedBeforeSend).not.toContain('"launchCurrentnessCapture"');
            const database = await openBrowserRecordDatabase();
            const storePrototype: IDBObjectStore = Object.getPrototypeOf(database.transaction('records').objectStore('records'));
            const put = storePrototype.put;
            const storageWrite = vi.spyOn(storePrototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
                if (typeof value === 'string' && value.includes(draftId) && value.includes('"launchCurrentnessCapture"')) {
                    if (disk === 'abort') {
                        const request = put.call(this, value, key);
                        this.transaction.addEventListener('abort', () => { aborted = true; });
                        this.transaction.abort();
                        return request;
                    }
                    const complete = this.transaction.oncomplete;
                    this.transaction.oncomplete = function (event) {
                        committed = true;
                        complete?.call(this, event);
                    };
                }
                return put.call(this, value, key);
            });
            onTestFinished(() => storageWrite.mockRestore());
        }
        if (home) managedConsentHttp = async (path, init) => {
            if (path === managedMachineActionEndpointPathV1('machines.managed.birth.get')) {
                // A Session produced for this request can be found by its creation tag before the computer links to it.
                return Response.json({ source: null });
            }
            if (path === '/v1/machines/managed/controller/admit') {
                if (disk) {
                    durableBeforeAdmission = committed;
                }
                managedAcquireRequests.push(JSON.parse(String(init?.body)).originalActionEnvelope.input);
                return await new Promise<Response>(() => {});
            }
            if (path === '/v1/machines/managed/controller/admit-control' && managedMachine) {
                const input = JSON.parse(String(init?.body));
                managedDeleteRequests.push({ actionId: input.action, target: input.homeId, input: input.input });
                managedMachine = { ...removedMachine(managedMachine), homeCreation: {} };
                return Response.json({ machine: managedMachine, presetContent: { content, recipients: [] }, replayed: false });
            }
            return null;
        };
        else managedActionHttp = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
            serverIdentityId: runtime.serverIdentityId, accountId: 'account-a', machineId: 'controller',
            installationId: 'installation', actionId: 'machines.managed.acquire', tokenEpoch: 0,
            // The page is reloaded before this answer arrives.
            execute: async request => { managedAcquireRequests.push(request); return await new Promise(() => {}); } });
        const sender = await mount(null, { managedMachineSelection: selection, draftScope: scope, draftId,
            authoringDraft: buildNewSessionAuthoringDraftFromResolvedInputs({ directory: '/tmp', prompt: 'Submitted work',
                agentTarget: null, profileId: '', permissionMode: 'default', connectedServices: null }),
            selectedMachineId: null, selectedMachine: null, promptStore: createNewSessionPromptStore('Submitted work'),
            onManagedMachineAcquisitionChange: value => writeNewSessionDraftToRepository({ scope, draftId,
                draft: { ...input, input: 'Submitted work', managedMachineAcquisition: value, updatedAt: 2 } }),
            onManagedMachineEnrolled: async () => { throw new Error('unexpected_enrollment'); } });
        await act(async () => { void sender.getCurrent().handleCreateSession(); });
        await vi.waitFor(() => expect(managedAcquireRequests).toHaveLength(1));
        const requestId = draft()!.managedMachineAcquisition!.requestId;
        expect(managedAcquireRequests[0]).toMatchObject({ agentStart: { initialInput: { text: 'Submitted work' } } });
        await sender.unmount();
        if (disk === 'abort') {
            expect(aborted).toBe(true);
            expect(durableBeforeAdmission).toBe(false);
            expect(await readStoredDraft()).not.toContain('"launchCurrentnessCapture"');
            resetSessionDraftRepositoryForTests();
            return;
        }
        if (disk) {
            const storedAfterSend = await readStoredDraft();
            expect(storedAfterSend).toContain(requestId);
            expect(storedAfterSend).toContain('"launchCurrentnessCapture"');
            expect(durableBeforeAdmission).toBe(true);
        } else {
            await flushSessionDraft({ scope, address });
        }
        resetSessionDraftRepositoryForTests();
        if (disk || pressedAgain || stopped?.startsWith('cancel')) {
            await reloadSessionDraftFromLocalPersistence({ scope, address });
        }
        managedActionHttp = null;

        if (home) managedPresetContent = { content, recipientEnvelope: null };
        const resource = { contributionRef: launch.provider, schemaVersion: 1, value: { nativeId: 'made' } };
        const ready = reload === 'after the Session started';
        const row = (done: boolean): ManagedMachineV1 => ManagedMachineV1Schema.parse({ id: 'made', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            ...(home ? { preset: { id: preset.id, revision: preset.revision, contentEncryptionMode: 'plain' } } : { launch, resource }),
            allocation: home && !done ? 'unsubmitted' : 'bound', bootstrapInstalled: true, creationState: 'active',
            desired: deleted === 'before the answer' ? 'delete' : 'start', desiredWhen: 'now', intentRevision: 0, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
            ...(done ? { enrolledMachineId: 'm1' } : {}),
            ...(home ? { creationRequestId: requestId, homeCreation: done ? {} : { pending: true } } : { controller }) });
        const report = (done: boolean) => actionOperationStore.mergeSnapshots({ serverId: runtime.serverId, snapshots: [{
            version: 1, operationId: 'made-operation', requestId, revision: done ? 2 : 1, actionId: 'machines.managed.acquire',
            state: done ? 'succeeded' : 'running', scope: { accountId: 'account-a', machineId: 'controller' }, title: 'Install',
            createdAt: 1, startedAt: 1, ...(done ? { settledAt: 2 } : {}), cancellation: 'supported',
            domainRef: { kind: 'managedMachine', id: 'made', resource, controller: controller!, ...(done ? { childSessionId: 'created-session' } : {}) } },
            // The new computer starts the Session under the same request, and tells its Account so.
            ...(done ? [{ version: 1 as const, operationId: 'guest-start', requestId, revision: 1, actionId: 'session.spawn_new', state: 'running' as const,
                scope: { accountId: 'account-a', machineId: 'm1' }, title: 'Create session', createdAt: 2, startedAt: 2, cancellation: 'supported' as const }] : [])] });
        const work = (done: boolean) => {
            managedMachine = row(done);
            if (!home) report(done);
            managedSessionLeft = done ? 'created-session' : null;
            // Its words may differ from the draft's: a title line or review comments change them.
            managedFirstMessage = done && arrived ? 'Work' : null;
            publishHomeAccountChange(runtime.serverId, undefined, { source: 'socket', managedMachineChangedIds: ['made'] });
        };
        const { presentNewSessionManagedRun } = await import('./screenModel/newSessionManagedRun');
        const acquisition = draft()!.managedMachineAcquisition!;
        expect(acquisition).toMatchObject({ requestId });
        expect(acquisition.managedId).toBeUndefined();
        const replace = vi.fn();
        let composer: Awaited<ReturnType<typeof mount>> | null = null;
        if (home && (!ready || pressedAgain) && !deleted) {
            composer = await mount(null, {
                managedMachineSelection: selection, managedMachineAcquisition: acquisition, draftScope: scope, draftId,
                selectedMachineId: pressedAgain ? 'm1' : null,
                selectedMachine: pressedAgain ? createMachineFixture({ id: 'm1', storageMode: 'plain' }) : null,
                promptStore: createNewSessionPromptStore(later ?? draft()!.input),
                launchUserAttemptId: draft()?.launchUserAttemptId, router: { push: vi.fn(), replace },
                onManagedMachineAcquisitionChange: () => {},
                onManagedMachineEnrolled: async () => {},
            });
        }
        const { NewSessionDraftsSection } = await import('@/components/sessions/shell/NewSessionDraftsSection');
        const drafts = composer ? await renderScreen(React.createElement(NewSessionDraftsSection), { wrapper: runtime.Wrapper }) : null;
        let deleting = false;
        let given = false;
        const lookup = createDeferred<void>();
        if (deleted === 'while its Session is looked up') managedSessionLookupGate = lookup.promise;
        const file = { id: 'file', status: 'pending', source: { kind: 'memory', name: 'a.txt', bytes: new Uint8Array([1]) } } as const;
        if (!arrived) writeNewSessionAttachmentDrafts(resolveNewSessionDraftAttachmentFlowId(draftId), [file], scope);
        const reopened = await renderHook(() => useNewSessionActionOperationReconciliation({ draftId, draftScope: scope,
            requestId: draft()?.launchUserAttemptId ?? null, managedMachineAcquisition: given ? null : draft()?.managedMachineAcquisition ?? null,
            localCreationInFlight: deleting || pressedAgain, disableDraftPersistence: vi.fn(), resetLaunchRequestId: vi.fn(), router: { replace } }),
        { wrapper: runtime.Wrapper });
        try {
            if (later) await act(async () => { writeNewSessionDraft({ scope, draftId, patch: { text: later }, materializationIntent: 'userEdit' }); });
            expect(drafts?.findByTestId(`session-draft-launching:new-session:${draftId}`) ?? null).toBeNull();
            if (stopped === 'cancel before inventory') {
                expect(composer!.getCurrent().retainedManagedMachine).toBeNull();
                managedMachine = row(false);
            } else {
                await act(async () => { work(ready); });
            }
            const settled = vi.fn();
            const afterCreated = vi.fn();
            if (pressedAgain) {
                await act(async () => { await startCreation(composer!, {
                    afterCreated, onAfterCreatedSettled: settled, deferAcceptedDraftClearToDocument: true,
                }); });
            }
            if (!ready) {
                // Nothing has started yet: the draft keeps its card and its text.
                expect(replace).not.toHaveBeenCalled();
                expect(draft()).toMatchObject({ input: later ?? 'Submitted work', managedMachineAcquisition: { requestId } });
                expect(managedSessionLookups).toEqual([]);
                if (composer) {
                    const run = () => {
                        const current = composer.getCurrent();
                        return presentNewSessionManagedRun({ selection, acquisition, select: () => {},
                            progress: current.managedMachineCreationProgress, retainedMachine: current.retainedManagedMachine,
                            retryCreation: current.retryManagedMachineCreation, cancel: current.cancelManagedMachineCreation });
                    };
                    if (stopped?.startsWith('cancel')) {
                        if (stopped === 'cancel after inventory') {
                            await vi.waitFor(() => expect(composer.getCurrent().retainedManagedMachine?.machine.id).toBe('made'));
                        }
                        await act(async () => { composer.getCurrent().cancelManagedMachineCreation(); });
                        await vi.waitFor(() => expect(managedDeleteRequests).toMatchObject([
                            { actionId: 'machines.managed.delete', input: { managedId: 'made' } },
                        ]));
                        expect(managedAcquireRequests).toHaveLength(1);
                        expect(managedMachine).toMatchObject({ desired: 'delete', allocation: 'confirmed-absent' });
                        expect(managedSessionLookups).toEqual([]);
                        expect(spawnRequests).toEqual([]);
                        expect(replace).not.toHaveBeenCalled();
                        expect(draft()?.input).toBe('Submitted work');
                        return;
                    }
                    await vi.waitFor(() => expect(drafts!.findByTestId(`session-draft-launching:new-session:${draftId}`)).toBeTruthy());
                    await vi.waitFor(() => expect(run()).toMatchObject({ kind: 'run', failure: null, onCancel: expect.any(Function),
                        steps: expect.arrayContaining([expect.objectContaining({ id: 'install', state: 'running' })]) }));
                    if (stopped === 'failure') {
                        await act(async () => {
                            managedMachine = { ...row(false), creationState: 'canceled', homeCreation: { errorCode: 'credential_unavailable' } };
                            publishHomeAccountChange(runtime.serverId, undefined, { source: 'socket', managedMachineChangedIds: ['made'] });
                        });
                        await vi.waitFor(() => expect(composer.getCurrent().managedMachineCreationProgress).toMatchObject({
                            kind: 'failed', managedId: 'made', code: 'credential_unavailable',
                        }));
                        expect(drafts!.findByTestId(`session-draft-launching:new-session:${draftId}`)).toBeNull();
                        expect(draft()?.input).toBe('Submitted work');
                        expect(replace).not.toHaveBeenCalled();
                        return;
                    }
                    await act(async () => {
                        managedMachine = { ...row(false), enrolledMachineId: 'm1' };
                        publishHomeAccountChange(runtime.serverId, undefined, { source: 'socket', managedMachineChangedIds: ['made'] });
                    });
                    await vi.waitFor(() => expect(run()).toMatchObject({ kind: 'run', failure: null,
                        steps: expect.arrayContaining([expect.objectContaining({ id: 'setup', state: 'running' })]) }));
                    expect(composer.params.promptStore.getPrompt()).toBe('Submitted work');
                }
                await act(async () => { work(true); });
            }
            if (deleted) {
                if (deleted === 'while its Session is looked up') {
                    await vi.waitFor(() => expect(managedSessionLookups).toHaveLength(1));
                    deleting = true;
                    await reopened.rerender();
                    given = true;
                    deleting = false;
                    await reopened.rerender();
                    await act(async () => { lookup.resolve(); });
                }
                // The person gave this computer up: its Session stays in the list, and nothing opens it from here.
                await act(async () => { await new Promise(resolve => setTimeout(resolve, 500)); });
                expect(replace).not.toHaveBeenCalled();
                expect(draft()).toMatchObject({ input: 'Submitted work' });
                expect(managedSessionLookups).toHaveLength(deleted === 'before the answer' ? 0 : 1);
                return;
            }
            await vi.waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
            expect(replace.mock.calls[0]![0]).toContain('/session/created-session');
            // The sent message is gone from the draft, newer text is not, and its next Send is a new start.
            expect(draft()?.input ?? '').toBe(later ?? '');
            expect(listNewSessionDraftProjections(scope).some(row => row.draftId === draftId)).toBe(Boolean(later));
            if (pressedAgain) {
                expect(settled).toHaveBeenCalledExactlyOnceWith({ status: 'rejected' });
                expect(afterCreated).not.toHaveBeenCalled();
            }
            // A message its Session never got stands in that Session's own box; one that arrived is not offered again.
            expect(getSessionComposerDraftSnapshot(scope, { kind: 'session', sessionId: 'created-session' })?.composer.text.value ?? '')
                .toBe(arrived ? '' : 'Submitted work');
            const files = sessionAttachmentDraftKey(resolveSessionAttachmentDraftScope({ ...scope, sessionId: 'created-session' }));
            await loadAttachmentDraftsForKey(files);
            expect(getAttachmentDraftsSnapshotForKey(files).map(draft => draft.id))
                .toEqual(arrived ? [] : ['file']);
            clearAttachmentDraftsForKey(files);
            await flushAttachmentDraftsForKey(files);
            expect(draft()?.managedMachineAcquisition ?? null).toBeNull();
            expect(draft()?.launchUserAttemptId).toBeUndefined();
            expect(spawnRequests).toEqual([]);
            expect(managedAcquireRequests).toHaveLength(1);
            expect(managedSessionLookups).toHaveLength(home ? 1 : 0);
        } finally {
            await reopened.unmount();
            await composer?.unmount();
            await drafts?.unmount();
            if (!arrived) await deleteSessionDraft({ scope, address: { kind: 'session', sessionId: 'created-session' } });
            resetSessionDraftRepositoryForTests();
        }
    });
    // Owner ruling 2026-12-05: the creation stands above the draft's composer; no Session exists until the machine is ready.
    it('keeps a refused creation on the draft with its ways forward, and Retry sends the same draft again', async () => {
        const { presentNewSessionManagedRun } = await import('./screenModel/newSessionManagedRun');
        const selection = await createManagedDraft();
        managedActionHttp = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
            serverIdentityId: runtime.serverIdentityId, accountId: 'account-a', machineId: 'controller',
            installationId: 'installation', actionId: 'machines.managed.acquire', tokenEpoch: 0,
            execute: input => { managedAcquireRequests.push(input); return null; },
            failure: () => ({ errorCode: 'policy_denied_field', error: 'policy_denied_field' }),
        });
        managedDeleteSettings = ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'machines.managed.acquire': ['ui'] } });
        const { storage } = await import('@/sync/domains/state/storageStore');
        storage.getState().applySettingsForScope({ serverId: runtime.serverId, accountId: 'account-a' },
            { ...storage.getState().settings, actionsSettingsV1: managedDeleteSettings }, 1);
        const hook = await mount(null, { managedMachineSelection: selection,
            selectedMachineId: null, selectedMachine: null, launchUserAttemptId: 'fresh-send',
            promptStore: createNewSessionPromptStore('Fix the flaky checkout test'),
            onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled: async () => { throw new Error('unexpected_enrollment'); } });
        try {
            await act(async () => { await hook.getCurrent().handleCreateSession({ managedMachineOnly: true }); });
            const changeMachine = vi.fn();
            const editSettings = vi.fn();
            const cancel = vi.fn();
            const current = hook.getCurrent();
            const run = presentNewSessionManagedRun({ selection, acquisition: null, select: () => {},
                progress: current.managedMachineCreationProgress,
                retryCreation: current.retryManagedMachineCreation, changeMachine, editSettings, cancel });
            expect(run).toMatchObject({ kind: 'run', onChooseAnother: changeMachine, onEditSettings: expect.any(Function), onCancel: cancel });
            // Edit settings opens the creation's own scope (0654b7cb3f9), so the surface binds that scope for the caller.
            if (run?.kind === 'run') run.onEditSettings?.();
            expect(editSettings).toHaveBeenCalledOnce();
            expect(run?.kind === 'run' && run.failure?.details).toContain('policy_denied_field');
            // No Session was asked for, and the draft keeps its text.
            expect(spawnRequests).toEqual([]);
            expect(hook.params.promptStore.getPrompt()).toBe('Fix the flaky checkout test');
            expect(run).toMatchObject({ retrySends: true });
            await act(async () => { await hook.getCurrent().handleCreateSession({ managedMachineOnly: true }); });
            await vi.waitFor(() => expect(managedAcquireRequests).toHaveLength(2));
            expect(managedAcquireRequests[1]).toMatchObject({ selection: selection.selection });
            expect(spawnRequests).toEqual([]);
        } finally { await hook.unmount(); }
    });
    it.each(['', 'Keep my drafted prompt'])('creates a Machine in the composer without starting a Session or changing its prompt (%s)', async prompt => {
        const { Modal } = await import('@/modal');
        const selection = await createManagedDraft();
        managedMachine = { id: 'create-only-paid', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: selection.receipt.launch, controller: selection.receipt.controller, enrolledMachineId: 'm1', allocation: 'bound',
            resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: {} }, creationState: 'active',
            desired: 'start', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        const onManagedMachineEnrolled = vi.fn();
        const hook = await mount(await readCurrentProjection(), { managedMachineSelection: selection,
            managedMachineAcquisition: { requestId: 'create-only', selection: selection.selection, managedId: managedMachine.id },
            onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled,
            promptStore: createNewSessionPromptStore(prompt) });
        let creating: unknown;
        try {
            await act(async () => { creating = hook.getCurrent().handleCreateSession({ managedMachineOnly: true }); });
            await vi.waitFor(() => expect(onManagedMachineEnrolled).toHaveBeenCalledWith('m1', expect.any(AbortSignal), { waitForAgent: false }));
            await act(async () => { await creating; });
            expect(spawnRequests).toEqual([]);
            expect(managedAcquireRequests).toEqual([]);
            expect(Modal.confirm).not.toHaveBeenCalled();
            expect(hook.params.promptStore.getPrompt()).toBe(prompt);
            expect(hook.params.router.replace).not.toHaveBeenCalled();
        } finally {
            spawnResult.resolve({ type: 'error', code: 'target_unavailable', retryable: false });
            await act(async () => { await creating; });
            await hook.unmount();
        }
    });
    it.each([
        { label: 'carries the owner typed cause unchanged', thrown: Object.assign(new Error('retired'), { code: 'enrollment_retired' }),
            code: 'enrollment_retired' },
        { label: 'keeps the generic code for a codeless throw and its first cause in the diagnostic', thrown: new TypeError('boom'),
            code: 'managed_creation_failed' },
    ])('$label when the enrolled-Machine continuation throws', async ({ thrown, code }) => {
        const selection = await createManagedDraft();
        managedMachine = { id: 'create-only-throws', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: selection.receipt.launch, controller: selection.receipt.controller, enrolledMachineId: 'm1', allocation: 'bound',
            resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: {} }, creationState: 'active',
            desired: 'start', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        const hook = await mount(await readCurrentProjection(), { managedMachineSelection: selection,
            managedMachineAcquisition: { requestId: 'create-only-throws', selection: selection.selection, managedId: managedMachine.id },
            onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled: async () => { throw thrown; },
            promptStore: createNewSessionPromptStore('') });
        try {
            await act(async () => { await hook.getCurrent().handleCreateSession({ managedMachineOnly: true }); });
            const progress = hook.getCurrent().managedMachineCreationProgress;
            expect(progress).toMatchObject({ kind: 'failed', code });
            if (thrown instanceof TypeError) expect(progress).toMatchObject({ failureCause: { errorClass: 'TypeError' } });
        } finally { await hook.unmount(); }
    });
    it.each(['sent here', 'reloaded while it installs', 'reloaded after a start straight from the preset',
        'reloaded when only the computer is known', 'reloaded with nothing installing', 'reloaded out of reach',
        'reloaded and its sign-in is refused'] as const)(
        'continues the Composer requester enrollment question through the real managed Action (%s)', async journey => {
        // The Composer journey proves its admitted-pairing continuation. Administrator
        // password/decline belongs to the canonical creation-owner coverage in
        // newSessionManagedCreation.
        const { Modal } = await import('@/modal');
        const { storage } = await import('@/sync/domains/state/storageStore');
        const { ActionOperationSnapshotV1Schema } = await import('@happier-dev/protocol/actions/operations/v1');
        const { ExternalActionExecutionAuthorizationRequestV1Schema, ExternalActionExecutionAuthorizationV1Schema,
            projectExternalActionManagedAdmissionV1 } = await import('@happier-dev/protocol/actions/externalActionApi');
        const { computeExternalActionRequestEnvelopeDigestV1 } = await import('@happier-dev/protocol/actions/externalActionExecutionAuthorization');
        const { ManagedInstallationResponseV1Schema } = await import('@happier-dev/protocol/machines/managed/actionsV1');
        const { encodeBase64 } = await import('@happier-dev/protocol/crypto/base64');
        const { createDelegatedManagedPresetFixture } = await import('@/dev/testkit/fixtures/machineProvisionerFixtures');
        const { buildNewSessionAuthoringDraftFromResolvedInputs } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
        const nacl = (await import('tweetnacl')).default;
        const ordinary = await createManagedDraft();
        const installationKeys = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(6));
        const installationPublicKey = encodeBase64(installationKeys.publicKey, 'base64url');
        const machineInstallationPublicKey = encodeBase64(installationKeys.publicKey, 'base64');
        const preset = createDelegatedManagedPresetFixture({ preset: { id: 'team-preset', homeId: runtime.serverIdentityId,
            revision: 1, name: 'Team sandbox', owner: { kind: 'team', teamId: 'team' }, launch: ordinary.receipt.launch,
            controller: ordinary.receipt.controller, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
            custodianAccountId: 'company', installationPublicKey, descriptor: { id: 'native', title: 'Compute', icon: 'server',
                resourceKind: 'VM', schemaVersion: 1, launchSchema: { type: 'object', properties: {}, additionalProperties: false },
                resourceSchema: { type: 'object', properties: {}, additionalProperties: false }, platforms: ['linux'], prerequisites: [],
                billing: ordinary.receipt.billing, retention: ordinary.receipt.retentionCapabilities,
                actions: { check: 'check', acquire: 'acquire', bootstrap: 'bootstrap', inspect: 'inspect', power: 'power', destroy: 'destroy' },
            } });
        const enrollmentIdentity = { kind: 'guestProcess' as const, role: 'sandbox' as const };
        const { createManagedMachinePresetAcquireOverrideV1, projectManagedMachinePresetForRecipientV1, ManagedMachinePresetStoredContentV1Schema } = await import(
            '@happier-dev/protocol/machines/managed/managedMachinePresetContentV1',
        );
        const { ManagedOpaquePresetMachineV1Schema } = await import('@happier-dev/protocol/machines/managed/managedMachineV1');
        const { prepareManagedOpaquePresetReportV1 } = await import('@happier-dev/cli-common/machines/managed');
        const presetContentOverride = createManagedMachinePresetAcquireOverrideV1({
            presetId: preset.id,
            mode: 'plain',
            projection: projectManagedMachinePresetForRecipientV1({
                content: preset.content,
                recipients: preset.recipients,
                recipientAccountId: 'account-a',
            }),
            enrollmentIdentity,
        });
        if (!presetContentOverride) throw new Error('Expected exact opaque preset acquire override');
        const { createManagedMachineSelectionDraft } = await import('@/sync/domains/state/newSessionManagedMachineDraft');
        const selection = createManagedMachineSelectionDraft({
            selection: { kind: 'preset' as const, homeId: runtime.serverIdentityId, id: preset.id, revision: preset.revision },
            receipt: preset.opened.reviewedFacts,
            enrollmentIdentity,
            presetContentOverride,
            presetOrigin: {
                id: preset.id,
                homeId: preset.homeId,
                revision: preset.revision,
                ...(preset.controller ? { controller: preset.controller } : {}),
                ...(preset.controllerPoolId ? { controllerPoolId: preset.controllerPoolId } : {}),
                ...(preset.retention ? { retention: preset.retention } : {}),
                ...(preset.wakeOnAcceptedMessage !== undefined ? { wakeOnAcceptedMessage: preset.wakeOnAcceptedMessage } : {}),
            },
        });
        const managedResource = { contributionRef: ordinary.receipt.launch.provider, schemaVersion: 1,
            value: { nativeId: 'requester-native' } };
        const row = ManagedOpaquePresetMachineV1Schema.parse({ id: 'requester-paid', homeId: runtime.serverIdentityId,
            custodianAccountId: 'company', enrollmentAccountId: 'account-a', preset: {
                id: preset.id, revision: preset.revision, contentEncryptionMode: preset.contentEncryptionMode,
            },
            controller: ordinary.receipt.controller,
            controllerAccess: { custodian: { accountId: 'company' }, installationPublicKey },
            allocation: 'bound', creationState: 'active', desired: 'start', desiredWhen: 'now',
            intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false });
        const admittedSnapshot = prepareManagedOpaquePresetReportV1({
            machine: row,
            content: ManagedMachinePresetStoredContentV1Schema.parse(preset.content),
            recipients: preset.recipients,
            opened: { ...preset.opened.content, launch: preset.opened.launch, reviewedFacts: { ...preset.opened.reviewedFacts,
                provisioner: preset.opened.provisioner } },
            accountId: row.custodianAccountId,
            randomBytes: length => new Uint8Array(length).fill(7),
            nativeResult: { kind: 'bound', resource: managedResource },
        });
        if (!admittedSnapshot) throw new Error('Expected daemon-sealed admitted preset snapshot');
        managedMachine = row;
        const controller = row.controller;
        if (!controller) throw new Error('Expected a controller-bound managed Machine');
        const question = { kind: 'auth.approveRemoteProvisioning' as const, message: 'Sign this guest into your Account?' };
        const operation = ActionOperationSnapshotV1Schema.parse({ version: 1, operationId: 'requester-install', revision: 1,
            actionId: 'machines.managed.acquire', state: 'running', scope: { accountId: 'account-a', machineId: 'controller' },
            title: 'Create Team sandbox', createdAt: 1, startedAt: 1, cancellation: 'supported',
            domainRef: { kind: 'managedMachine', id: row.id, controller: row.controller, resource: managedResource,
                bootstrapTask: { id: 'requester-task', taskKind: 'remote.ssh.bootstrapMachine.v1', prompt: question } } });
        let answer: boolean | undefined;
        const operationReads: unknown[] = [];
        const taskResponses: ReturnType<typeof ManagedInstallationResponseV1Schema.parse>[] = [];
        const pairingApprovals: unknown[] = [];
        const controllerReads: string[] = [];
        const consentRequests: string[] = [];
        const guest = nacl.box.keyPair();
        managedConsentHttp = async (path, init) => {
            consentRequests.push(path);
            if (path === managedMachineActionEndpointPathV1('machines.managed.get')) return Response.json({
                machine: managedMachine,
                presetContent: projectManagedMachinePresetForRecipientV1({
                    content: admittedSnapshot.content,
                    recipients: preset.recipients,
                    recipientAccountId: 'account-a',
                }),
            });
            if (path === '/v1/machines/read-batch') return createMachineReadBatchResponseFixture(init?.body, id => {
                if (id === controller.machineId) {
                    controllerReads.push(path);
                    return {
                        ...createPlainSharedMachineRowFixture({ id, custodianAccountId: 'company',
                            machine: createMachineFixture({ id, activeAt: Date.now() }) }),
                        installationId: controller.installationId,
                        installationPublicKey: machineInstallationPublicKey,
                    };
                }
                // The enrolled guest is the requester's own Machine; its spawn admission is the served boundary's.
                return managedActionHttp?.machine.id === id ? managedActionHttp.machine : createPlainMachineRowFixture({ id, accountId: 'account-a' });
            });
            if (path === '/v1/actions/action.operations.get/execution-authorization'
                || path === '/v1/actions/action.operations.list/execution-authorization'
                || path === '/v1/actions/machines.managed.acquire/execution-authorization') {
                const actionId = path.includes('machines.managed.acquire') ? 'machines.managed.acquire'
                    : path.includes('action.operations.list') ? 'action.operations.list' : 'action.operations.get';
                const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(JSON.parse(String(init?.body)));
                const managedAdmission = envelope.v === 1
                    ? projectExternalActionManagedAdmissionV1(actionId, envelope.input) : envelope.managedAdmission;
                return Response.json(ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'exact-resource-root', installationRecipient: installationRecipientAnswerFixture(installationKeys, controller.installationId), binding: {
                    serverIdentityId: row.homeId, accountId: 'account-a', authentication: { kind: 'account', tokenEpoch: 0 },
                    machineId: controller.machineId, installationId: controller.installationId, custodianAccountId: 'company',
                    accountEncryptionMode: 'plain', actionId, requestId: envelope.requestId,
                    target: envelope.target, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
                    ...(actionId === 'machines.managed.acquire' ? {} : { managedAdmission }),
                } }));
            }
            if (path === '/v1/actions/machines.managed.acquire') {
                const body: unknown = JSON.parse(String(init?.body));
                if (!body || typeof body !== 'object' || !('envelope' in body)) throw new Error('Expected signed acquire');
                const envelope = ExternalActionRequestEnvelopeV1Schema.parse(body.envelope);
                managedAcquireRequests.push(envelope);
                return Response.json({ v: 1, actionId: 'machines.managed.acquire', requestId: envelope.requestId,
                    execution: { ok: true, result: { managedId: row.id, operation: { operationId: operation.operationId } } } });
            }
            if (path === '/v1/actions/action.operations.list') {
                if (journey === 'reloaded out of reach') return Response.json({ error: 'unavailable' }, { status: 503 });
                const body: unknown = JSON.parse(String(init?.body));
                if (!body || typeof body !== 'object' || !('envelope' in body)) throw new Error('Expected signed operation list');
                const envelope = ExternalActionRequestEnvelopeV1Schema.parse(body.envelope);
                expect(envelope.input).toMatchObject({ managed: { homeId: row.homeId, managedId: row.id } });
                return Response.json({ v: 1, actionId: 'action.operations.list', requestId: envelope.requestId,
                    execution: { ok: true, result: { items: journey === 'reloaded with nothing installing' ? [] : [operation], nextCursor: null } } });
            }
            if (path === '/v1/actions/action.operations.get') {
                const body: unknown = JSON.parse(String(init?.body));
                if (!body || typeof body !== 'object' || !('envelope' in body)) throw new Error('Expected signed operation read');
                const envelope = ExternalActionRequestEnvelopeV1Schema.parse(body.envelope);
                operationReads.push(envelope.input);
                if (answer === true) managedMachine = { ...row, enrolledMachineId: 'm1' };
                return Response.json({ v: 1, actionId: 'action.operations.get', requestId: envelope.requestId,
                    execution: { ok: true, result: { kind: 'found', operation: answer === undefined ? operation
                        : { ...operation, revision: 2, state: answer ? 'succeeded' : 'cancelled', settledAt: 2 } } } });
            }
            if (path === MANAGED_PRESET_ACQUIRE_ROUTING_PATH_V1) return Response.json({ kind: 'resolved', controller,
                controllerAccess: { installationPublicKey, custodian: { accountId: 'company' } } });
            if (path === '/v1/auth/request/status') return Response.json({ status: 'pending', supportsV2: true });
            if (path === '/v1/auth/response') {
                pairingApprovals.push(JSON.parse(String(init?.body)));
                return Response.json({ success: true });
            }
            if (path === '/v1/machines/controller' || path === '/v1/machines/controller/access') {
                controllerReads.push(path);
                return Response.json({}, { status: 403 });
            }
            return null;
        };
        managedConsentRpc = async (method, params) => {
            if (method !== RPC_METHODS.CAPABILITIES_INVOKE) return null;
            if (!params || typeof params !== 'object' || !('params' in params)) throw new Error('Expected managed task response');
            const response = ManagedInstallationResponseV1Schema.parse(params.params);
            taskResponses.push(response);
            if (response.delivery) return { ok: true, result: { ok: true, result: {
                publicKey: encodeBase64(guest.publicKey), homeServerIdentityId: row.homeId,
                enrollmentAccountId: 'account-a', supportsTokenOnly: true, pairingRequirement: 'v3',
                pairing: { secretB64Url: encodeBase64(new Uint8Array(32).fill(9), 'base64url'),
                    ...(journey === 'reloaded and its sign-in is refused' ? { createdAtMs: Date.now() - 2_000, expiresAtMs: Date.now() - 1_000 }
                        : { createdAtMs: Date.now(), expiresAtMs: Date.now() + 60_000 }) },
                // The admitted acquire is the sole approval root. The ordinary requester
                // fallback is covered by newSessionManagedCreation's presenter contract.
                reviewedParent: { actionId: 'machines.managed.acquire' },
            } } };
            if (response.answer && typeof response.answer === 'object' && 'password' in response.answer
                && typeof response.answer.password === 'string') answer = true;
            else if (!response.answer || typeof response.answer !== 'object' || !('approved' in response.answer)
                || typeof response.answer.approved !== 'boolean') throw new Error('Expected the human enrollment answer');
            else answer = response.answer.approved;
            return { ok: true, result: { ok: true, result: { ok: true } } };
        };
        const enrolled = vi.fn();
        let hook: Awaited<ReturnType<typeof mount>>;
        if (journey !== 'sent here') {
            const { presentNewSessionManagedRun } = await import('./screenModel/newSessionManagedRun');
            const { t } = await import('@/text');
            const acquisition = { requestId: 'sent-before-reload', selection: selection.selection, managedId: row.id,
                ...(journey === 'reloaded when only the computer is known' ? {} : { operation: { operationId: operation.operationId } }) };
            // Chosen as it stands, a preset has no reviewed facts, so the draft names no managing computer.
            const chosen = journey === 'reloaded after a start straight from the preset' && selection.selection.kind === 'preset'
                ? createManagedMachineSelectionDraft({ deferredAuthorPreset: true, selection: selection.selection, presetContentOverride,
                    presetOrigin: { id: preset.id, homeId: preset.homeId, revision: preset.revision, name: 'Team sandbox' } }) : selection;
            const read = () => presentNewSessionManagedRun({ selection: chosen, acquisition, select: () => {},
                progress: hook.getCurrent().managedMachineCreationProgress,
                retainedMachine: hook.getCurrent().retainedManagedMachine ?? undefined });
            const card = () => { const run = read(); return run?.kind === 'run' ? run : null; };
            const interrupted = t('managedMachines.creation.interruptedTitle');
            hook = await mount(await readCurrentProjection(), { managedMachineSelection: chosen, managedMachineAcquisition: acquisition,
                selectedMachineId: null, selectedMachine: null, onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled: async () => {} });
            try {
                if (journey === 'reloaded with nothing installing') {
                    await vi.waitFor(() => expect(card()?.title).toBe(interrupted));
                } else if (journey === 'reloaded out of reach') {
                    // Nobody said that it stopped, so the card says only that it can't be read.
                    await vi.waitFor(() => expect(hook.getCurrent().managedMachineCreationProgress)
                        .toMatchObject({ kind: 'failed', stateUnread: true, managedId: row.id }));
                    expect(card()?.title).not.toBe(interrupted);
                } else if (journey === 'reloaded and its sign-in is refused') {
                    // Its question is still open, so the card names it and leads to the computer's page.
                    await vi.waitFor(() => expect(card()?.title, JSON.stringify(taskResponses)).toBe(t('machineSignIn.inboxTitle')));
                    expect(card()?.failure?.cause).toBe(`${t('machineSignIn.notConfirmed')} ${t('machineSignIn.causeExpired')}`);
                    expect(card()?.opensMachine).toEqual({ serverId: selection.selection.homeId, managedId: row.id });
                    expect(card()?.steps.some(step => step.state === 'running')).toBe(false);
                    expect(taskResponses).toEqual([expect.objectContaining({ delivery: { kind: 'terminalPairing' } })]);
                    expect(pairingApprovals).toEqual([]);
                } else {
                    // The computer waits for the person's sign-in; the page they sent from answers it, reloaded or not.
                    await vi.waitFor(() => expect(taskResponses, JSON.stringify(hook.getCurrent().managedMachineCreationProgress))
                        .toContainEqual(expect.objectContaining({ answer: { approved: true } })));
                    expect(hook.getCurrent().managedMachineCreationProgress).toMatchObject({ kind: 'acquiring', managedId: row.id,
                        operation: { operationId: operation.operationId } });
                    expect(card()?.title).not.toBe(interrupted);
                    expect(card()?.steps.map(step => step.state)).toEqual(['succeeded', 'running', 'pending', 'pending']);
                }
                expect(managedAcquireRequests).toEqual([]);
                expect(spawnRequests).toEqual([]);
            } finally { await hook.unmount(); }
            return;
        }
        hook = await mount(await readCurrentProjection(), {
            managedMachineSelection: selection, managedMachineAcquisition: null, selectedMachineId: null, selectedMachine: null,
            authoringDraft: buildNewSessionAuthoringDraftFromResolvedInputs({ directory: '/tmp', prompt: 'Do the submitted work',
                agentTarget, connectedServices: null }),
            onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled: async machineId => {
                enrolled(machineId);
                await hook.rerender({ ...hook.params, selectedMachineId: machineId, selectedMachine: createMachineFixture({ id: machineId }) });
            },
        });
        let send: Promise<void> | undefined;
        try {
            expect(storage.getState().machines.controller).toBeUndefined();
            await act(async () => { send = startCreation(hook, { initialMessage: 'skip' }); });
            await vi.waitFor(() => expect(taskResponses).toContainEqual(
                expect.objectContaining({ delivery: { kind: 'terminalPairing' } }),
            ));
            expect(Modal.confirm).not.toHaveBeenCalled();
            await vi.waitFor(() => expect(spawnRequests, JSON.stringify({
                progress: hook.getCurrent().managedMachineCreationProgress, taskResponseCount: taskResponses.length,
                pairingApprovalCount: pairingApprovals.length, operationReadCount: operationReads.length,
            })).toHaveLength(1));
            expect(enrolled).toHaveBeenCalledWith('m1');
            expect(spawnRequests[0]?.executionTarget).toEqual({ serverId: runtime.serverId, machineId: 'm1' });
            expect(pairingApprovals).toEqual([expect.objectContaining({ responseKind: 'tokenOnly' })]);
            expect(operationReads).toEqual(Array.from({ length: 2 }, () => expect.objectContaining({
                managed: { homeId: row.homeId, managedId: row.id }, operationId: operation.operationId,
                waitForTerminal: true, includeManagedPrompt: true,
            })));
            expect(taskResponses).toEqual([
                expect.objectContaining({ delivery: { kind: 'terminalPairing' } }),
                expect.objectContaining({ homeId: row.homeId, managedId: row.id, operationId: operation.operationId,
                    taskId: 'requester-task', controller: row.controller, expectedIntentRevision: 1,
                    expectedPromptKind: question.kind, answer: { approved: true } }),
            ]);
            // An opaque preset row's structural correlation never makes the sealed native resource public (projectManagedEnrollmentCorrelationV1).
            expect(taskResponses[1]).not.toHaveProperty('resource');
            // A direct structural origin proves its current foreign controller through the one
            // canonical Machine-row read; it never re-fetches the selected preset.
            // The preset origin binder's exact route carries the controller's installation key, so no Machine row is read for it.
            expect(consentRequests.filter(path => path === MANAGED_PRESET_ACQUIRE_ROUTING_PATH_V1)).toHaveLength(1);
            expect(controllerReads).toEqual([]);
            expect(consentRequests).not.toContain('/v1/machines/presets/get');
            expect(managedAcquireRequests).toHaveLength(1);
            expect(managedAcquireRequests[0]).toMatchObject({ target: { kind: 'machine', machineId: controller.machineId },
                input: { selection: selection.selection, presetContentOverride } });
            expect(managedAcquireRequests[0]).not.toMatchObject({ input: { enrollmentIdentity: expect.anything() } });
        } finally {
            hook.getCurrent().cancelManagedMachineCreation();
            spawnResult.resolve({ type: 'error', code: 'target_unavailable', retryable: false });
            await act(async () => { await send; });
            await hook.unmount();
        }
    });
    it('retires acknowledged failed-setup Delete custody without sending the held prompt or replaying its request', async () => {
        const selection = await createManagedDraft();
        managedMachine = { id: 'delete-paid', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: selection.receipt.launch, controller: selection.receipt.controller, enrolledMachineId: 'm1', allocation: 'bound',
            resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: { nativeId: 'retained-native' } },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 4,
            preset: { id: 'preset', revision: 1, contentEncryptionMode: 'plain' }, machineSetup: { setup: { scripts: [{ body: 'echo setup' }] },
                state: 'failed', errorCode: 'setup_failed' },
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        managedDeleteSettings = ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'machines.managed.delete': ['ui'] } });
        managedActionHttp = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
            serverIdentityId: runtime.serverIdentityId, accountId: 'account-a', machineId: 'controller',
            installationId: 'installation', actionId: 'machines.managed.delete', tokenEpoch: 0,
            execute: (input, context) => {
                managedDeleteRequests.push({ actionId: 'machines.managed.delete', target: context.target, input });
                return { kind: 'accepted', managedId: 'delete-paid', intentRevision: 5, operation: { operationId: 'delete' },
                    machineReferences: { homeId: runtime.serverIdentityId, machineId: 'm1', coverage: 'complete', references: [], unavailable: [] } };
            },
        });
        const inputs = await readCurrentProjection();
        const { storage } = await import('@/sync/domains/state/storageStore');
        const scope = { serverId: runtime.serverId, accountId: 'account-a' };
        storage.getState().applySettingsForScope(scope, { ...storage.getState().settings, actionsSettingsV1: managedDeleteSettings }, 1);
        const { Modal } = await import('@/modal');
        vi.mocked(Modal.confirm).mockResolvedValueOnce(true);
        const acquisitions: unknown[] = [];
        const attempts: unknown[] = [];
        const retired = vi.fn();
        const hook = await mount(inputs, {
            managedMachineSelection: selection,
            managedMachineAcquisition: { requestId: 'original-send', selection: selection.selection, managedId: 'delete-paid' },
            launchUserAttemptId: 'original-send', onLaunchUserAttemptIdChange: value => attempts.push(value),
            onManagedMachineAcquisitionChange: value => acquisitions.push(value),
            onManagedMachineEnrolled: async () => {}, onManagedMachineDeleteRequested: retired,
        });
        try {
            hook.params.promptStore.setPrompt('Original held prompt');
            await act(async () => { await hook.getCurrent().handleCreateSession({ inputTextOverride: 'Original held prompt' }); });
            await vi.waitFor(() => expect(hook.getCurrent().managedMachineCreationProgress)
                .toMatchObject({ kind: 'failed', code: 'setup_failed' }));
            hook.params.promptStore.setPrompt('Preserve my later edits too');
            await act(async () => { hook.getCurrent().cancelManagedMachineCreation(); });
            await vi.waitFor(() => expect(retired, JSON.stringify({
                progress: hook.getCurrent().managedMachineCreationProgress, requests: managedDeleteRequests,
                acquisitions, attempts, confirmation: vi.mocked(Modal.confirm).mock.calls,
            })).toHaveBeenCalledOnce());
            expect(managedDeleteRequests).toContainEqual({ actionId: 'machines.managed.delete',
                target: { kind: 'machine', machineId: 'controller' }, input: { homeId: runtime.serverIdentityId,
                    managedId: 'delete-paid', when: 'now', expectedRevision: 4, intent: 'delete', reviewedDependencies: true } });
            expect(acquisitions.at(-1)).toBeNull();
            expect(attempts.at(-1)).toBeNull();
            expect(hook.params.promptStore.getPrompt()).toBe('Preserve my later edits too');
            expect(hook.getCurrent().managedMachineCreationProgress.kind).toBe('idle');
            await act(async () => {
                hook.getCurrent().retryManagedMachineSetup();
                hook.getCurrent().continueWithoutManagedMachineSetup();
                hook.getCurrent().cancelManagedMachineCreation();
            });
            expect(managedDeleteRequests.filter(request => request.actionId === 'machines.managed.delete')).toHaveLength(1);
            expect(spawnRequests).toEqual([]);
        } finally { await hook.unmount(); }
    });
    it.each(['its answer is lost', 'an earlier press deleted it'] as const)('retires a failed creation only once its computer is gone, although %s', async how => {
        const selection = await createManagedDraft();
        const deleteRequestIds: Array<string | undefined> = [];
        const failed: ManagedMachineV1 = { id: 'lost-delete', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: selection.receipt.launch, controller: selection.receipt.controller, enrolledMachineId: 'm1', allocation: 'bound',
            resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: { nativeId: 'retained-native' } },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 4,
            preset: { id: 'preset', revision: 1, contentEncryptionMode: 'plain' }, machineSetup: { setup: { scripts: [{ body: 'echo setup' }] },
                state: 'failed', errorCode: 'setup_failed' },
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        managedMachine = failed;
        managedDeleteSettings = ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'machines.managed.delete': ['ui'] } });
        managedActionHttp = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
            serverIdentityId: runtime.serverIdentityId, accountId: 'account-a', machineId: 'controller',
            installationId: 'installation', actionId: 'machines.managed.delete', tokenEpoch: 0,
            execute: (input, context) => {
                managedDeleteRequests.push({ actionId: 'machines.managed.delete', target: context.target, input });
                managedMachine = { ...failed, desired: 'delete', intentRevision: 5 };
                deleteRequestIds.push(context.requestId);
                if (deleteRequestIds.length === 1) throw new TypeError('Network request failed');
                return { kind: 'accepted', managedId: 'lost-delete', intentRevision: 5, operation: { operationId: 'delete' },
                    machineReferences: { homeId: runtime.serverIdentityId, machineId: 'm1', coverage: 'complete', references: [], unavailable: [] } };
            },
        });
        const inputs = await readCurrentProjection();
        const { storage } = await import('@/sync/domains/state/storageStore');
        storage.getState().applySettingsForScope({ serverId: runtime.serverId, accountId: 'account-a' },
            { ...storage.getState().settings, actionsSettingsV1: managedDeleteSettings }, 1);
        const { Modal } = await import('@/modal');
        const acquisitions: unknown[] = [];
        const retired = vi.fn();
        const hook = await mount(inputs, {
            managedMachineSelection: selection,
            managedMachineAcquisition: { requestId: 'lost-send', selection: selection.selection, managedId: 'lost-delete' },
            launchUserAttemptId: 'lost-send', onLaunchUserAttemptIdChange: () => {},
            onManagedMachineAcquisitionChange: value => acquisitions.push(value),
            onManagedMachineEnrolled: async () => {}, onManagedMachineDeleteRequested: retired,
        });
        try {
            hook.params.promptStore.setPrompt('Held prompt');
            await act(async () => { await hook.getCurrent().handleCreateSession({ inputTextOverride: 'Held prompt' }); });
            await vi.waitFor(() => expect(hook.getCurrent().managedMachineCreationProgress)
                .toMatchObject({ kind: 'failed', code: 'setup_failed' }));
            vi.mocked(Modal.confirm).mockClear();
            if (how === 'its answer is lost') vi.mocked(Modal.confirm).mockResolvedValueOnce(true);
            else managedMachine = removedMachine(failed);
            await act(async () => { hook.getCurrent().cancelManagedMachineCreation(); });
            await vi.waitFor(() => expect(retired, JSON.stringify(hook.getCurrent().managedMachineCreationProgress)).toHaveBeenCalledOnce());
            // Home took it: asked once more under the same request, it answers with the removal that runs.
            expect(deleteRequestIds).toHaveLength(how === 'its answer is lost' ? 2 : 0);
            expect(deleteRequestIds[1]).toBe(deleteRequestIds[0]);
            expect(Modal.confirm).toHaveBeenCalledTimes(how === 'its answer is lost' ? 1 : 0);
            expect(acquisitions.at(-1)).toBeNull();
            expect(hook.getCurrent().managedMachineCreationProgress).toEqual({ kind: 'idle' });
            expect(hook.params.promptStore.getPrompt()).toBe('Held prompt');
        } finally { await hook.unmount(); }
    });
    it.each([
        ['an ended computer', 'reopened', 'new'], ['no computer', 'reopened', 'same'], ['a computer', 'reopened', 'joined'],
        ['an ended computer', 'open', 'new'], ['a computer', 'open', 'same'],
        ['a request no provider got', 'reopened', 'new'], ['a request no provider got', 'open', 'new'],
    ] as const)('sends a Start whose earlier try left %s (%s draft) under the request Home accepts (%s)', async (left, draft, expected) => {
        const selection = await createManagedDraft();
        const row: ManagedMachineV1 = { id: 'earlier-try', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: selection.receipt.launch, controller: selection.receipt.controller, allocation: 'unsubmitted',
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        const settle = () => { managedMachine = left === 'no computer' ? null : left === 'a request no provider got' ? row
            : left === 'a computer' ? { ...row, allocation: 'bound',
                resource: { contributionRef: row.launch.provider, schemaVersion: 1, value: { nativeId: 'earlier-native' } } }
            : { ...row, creationState: 'canceled', allocation: 'confirmed-absent', desired: 'delete', intentRevision: 1 }; };
        const requestIds: Array<string | undefined> = [];
        managedActionHttp = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
            serverIdentityId: runtime.serverIdentityId, accountId: 'account-a', machineId: 'controller',
            installationId: 'installation', actionId: 'machines.managed.acquire', tokenEpoch: 0,
            execute: (input, { requestId }) => { managedAcquireRequests.push(input); requestIds.push(requestId); settle(); return null; },
            failure: () => ({ errorCode: 'guest_payload_missing', error: 'guest_payload_missing' }),
        });
        const { buildNewSessionAuthoringDraftFromResolvedInputs } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
        const acquisitions: unknown[] = [];
        if (draft === 'reopened') settle();
        const hook = await mount(null, { managedMachineSelection: selection,
            authoringDraft: buildNewSessionAuthoringDraftFromResolvedInputs({ directory: '/tmp', prompt: 'Submitted work',
                agentTarget: null, permissionMode: 'default', connectedServices: null }),
            managedMachineAcquisition: draft === 'reopened' ? { requestId: 'earlier-send', selection: selection.selection } : null,
            selectedMachineId: null, selectedMachine: null, launchUserAttemptId: 'earlier-send',
            promptStore: createNewSessionPromptStore('Submitted work'),
            onManagedMachineAcquisitionChange: value => acquisitions.push(value),
            onManagedMachineEnrolled: async () => { throw new Error('unexpected_enrollment'); } });
        try {
            if (draft === 'open') {
                await act(async () => { await hook.getCurrent().handleCreateSession(); });
                expect(requestIds).toEqual(['earlier-send']);
                requestIds.length = 0;
            }
            // Retry and Send pressed after each other are one start.
            await act(async () => { const { handleCreateSession } = hook.getCurrent(); await Promise.all([handleCreateSession(), handleCreateSession()]); });
            if (expected === 'joined') {
                expect(requestIds).toEqual([]);
                expect(acquisitions.at(-1)).toMatchObject({ requestId: 'earlier-send', managedId: 'earlier-try' });
                return;
            }
            expect(requestIds, JSON.stringify(hook.getCurrent().managedMachineCreationProgress)).toHaveLength(1);
            if (expected === 'same') expect(requestIds[0]).toBe('earlier-send');
            else expect(requestIds[0]).not.toBe('earlier-send');
            expect(managedAcquireRequests.at(-1)).toMatchObject({ agentStart: { initialInput: { text: 'Submitted work' } } });
            expect(acquisitions.at(-1)).toMatchObject({ requestId: requestIds[0] });
            expect(managedCancelRequests).toEqual(left === 'a request no provider got'
                ? [{ homeId: row.homeId, managedId: row.id, expectedIntentRevision: 0 }] : []);
        } finally { await hook.unmount(); }
    });
    it.each<Readonly<{ left: string; expected: 'new' | 'stays' | 'waits'; removal?: string; owner?: string;
        desired?: ManagedMachineV1['desired']; operation?: Record<string, unknown> }>>([
        { left: 'it can be removed', expected: 'new' }, { left: 'its removal fails', removal: 'native_effect_failed', expected: 'stays' },
        { left: 'an earlier removal failed', desired: 'delete', expected: 'new' },
        { left: 'its creation still runs', operation: { state: 'running' }, expected: 'waits' },
        { left: 'it was made for somebody else', owner: 'account-b', expected: 'waits' },
    ])('tries again after a computer was made but never joined, never beside it, when $left: $expected', async ({ expected, ...left }) => {
        const { Modal } = await import('@/modal');
        const selection = await createManagedDraft();
        const row: ManagedMachineV1 = { id: 'left-behind', homeId: runtime.serverIdentityId, custodianAccountId: left.owner ?? 'account-a',
            launch: selection.receipt.launch, controller: selection.receipt.controller, allocation: 'may-exist', creationState: 'active',
            desired: left.desired ?? 'start', desiredWhen: 'now', intentRevision: 2,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        managedMachine = row;
        managedDeleteFailure = left.removal ?? null;
        managedFirstOperation = left.operation ?? { settledAt: 2, state: 'failed', error: { errorCode: 'action_failed', error: 'action_failed' },
            domainRef: { kind: 'managedMachine', id: row.id, controller: row.controller } };
        managedDeleteSettings = ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'machines.managed.delete': ['ui'], 'machines.managed.acquire': ['ui'] } });
        const { storage } = await import('@/sync/domains/state/storageStore');
        storage.getState().applySettingsForScope({ serverId: runtime.serverId, accountId: 'account-a' },
            { ...storage.getState().settings, actionsSettingsV1: managedDeleteSettings }, 1);
        const http = { serverUrl: 'https://session-pane.test', serverIdentityId: runtime.serverIdentityId, accountId: 'account-a',
            machineId: 'controller', installationId: 'installation', tokenEpoch: 0 };
        const requestIds: Array<string | undefined> = [];
        const removals = await createExternalActionAccountHttpBoundary({ ...http, actionId: 'machines.managed.delete', execute: input => {
            managedDeleteRequests.push({ actionId: 'machines.managed.delete', target: null, input });
            managedMachine = { ...row, desired: 'delete', intentRevision: 3 };
            return { kind: 'accepted', managedId: row.id, intentRevision: 3, operation: { operationId: 'delete' },
                machineReferences: { homeId: row.homeId, machineId: null, coverage: 'complete', references: [], unavailable: [] } };
        } });
        const creations = await createExternalActionAccountHttpBoundary({ ...http, actionId: 'machines.managed.acquire',
            execute: (input, { requestId }) => {
                // One computer at a time: the first is gone before the next is asked for.
                expect(managedMachine).toMatchObject({ allocation: 'confirmed-absent' });
                managedAcquireRequests.push(input); requestIds.push(requestId); return null;
            },
            failure: () => ({ errorCode: 'guest_payload_missing', error: 'guest_payload_missing' }) });
        managedActionHttp = { ...creations, handle: async (url: URL, init?: RequestInit) =>
            await removals.handle(url, init) ?? await creations.handle(url, init) };
        const { buildNewSessionAuthoringDraftFromResolvedInputs } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
        const hook = await mount(null, { managedMachineSelection: selection,
            authoringDraft: buildNewSessionAuthoringDraftFromResolvedInputs({ directory: '/tmp', prompt: 'Submitted work',
                agentTarget: null, permissionMode: 'default', connectedServices: null }),
            managedMachineAcquisition: { requestId: 'first-send', selection: selection.selection, managedId: row.id, operation: { operationId: 'bot-install' } },
            selectedMachineId: null, selectedMachine: null, launchUserAttemptId: 'first-send', promptStore: createNewSessionPromptStore('Submitted work'),
            onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled: async () => { throw new Error('unexpected_enrollment'); } });
        vi.mocked(Modal.confirm).mockClear();
        try {
            await act(async () => { const { handleCreateSession } = hook.getCurrent(); await Promise.all([handleCreateSession(), handleCreateSession()]); });
            const state = JSON.stringify(hook.getCurrent().managedMachineCreationProgress);
            expect(managedDeleteRequests, state).toHaveLength(expected === 'waits' ? 0 : 1);
            expect(requestIds, state).toHaveLength(expected === 'new' ? 1 : 0);
            // The person asked for another try, not for a question about the one that failed.
            expect(Modal.confirm).not.toHaveBeenCalled();
            if (expected === 'new') {
                expect(requestIds[0]).not.toBe('first-send');
                expect(managedAcquireRequests[0]).toMatchObject({ agentStart: { initialInput: { text: 'Submitted work' } } });
            }
            if (expected === 'stays') expect(hook.getCurrent().managedMachineCreationProgress)
                .toMatchObject({ kind: 'failed', code: 'native_effect_failed', managedId: row.id });
        } finally { await hook.unmount(); }
    });
    it.each([
        ['one no provider got yet', 'the work still runs'], ['one no provider got yet', 'its Cancel is refused'],
        ['one no provider got yet', 'its work cannot be read'], ['an unfinished installation', 'its work cannot be read'],
        ['one no provider got yet', 'the Home is making it'],
    ] as const)('sends no second request beside %s when %s', async (left, why) => {
        const selection = await createManagedDraft();
        managedMachine = { id: 'not-yet', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: selection.receipt.launch, controller: selection.receipt.controller,
            ...(why === 'the Home is making it' ? { homeCreation: { pending: true as const } } : {}), ...(left === 'an unfinished installation'
                ? { allocation: 'bound' as const, bootstrapInstalled: true,
                    resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: { nativeId: 'half-native' } } }
                : { allocation: 'unsubmitted' as const }),
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        managedCancelRefused = true;
        managedOperationUnreadable = why === 'its work cannot be read';
        managedActionHttp = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
            serverIdentityId: runtime.serverIdentityId, accountId: 'account-a', machineId: 'controller',
            installationId: 'installation', actionId: 'machines.managed.acquire', tokenEpoch: 0,
            execute: input => { managedAcquireRequests.push(input); return null; } });
        const hook = await mount(null, { managedMachineSelection: selection,
            managedMachineAcquisition: { requestId: 'first-send', selection: selection.selection, managedId: 'not-yet',
                ...(why === 'its Cancel is refused' || why === 'the Home is making it' ? {} : { operation: { operationId: 'bot-install' } }) },
            selectedMachineId: null, selectedMachine: null, promptStore: createNewSessionPromptStore('Changed work'),
            onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled: async () => {} });
        try {
            await act(async () => {
                const sent = hook.getCurrent().handleCreateSession();
                // The Home settles its own creation later; this press only follows it.
                if (why !== 'the Home is making it') await sent;
            });
            if (why === 'the Home is making it') await vi.waitFor(() => expect(hook.getCurrent().managedMachineCreationProgress?.kind).toBe('enrollment_pending'));
            expect(managedAcquireRequests).toEqual([]);
            expect(managedCancelRequests).toHaveLength(why === 'its Cancel is refused' ? 1 : 0);
            expect(hook.getCurrent().managedMachineCreationProgress).toMatchObject(why === 'the Home is making it'
                ? { kind: 'enrollment_pending', managedId: 'not-yet' } : why === 'the work still runs'
                ? { kind: 'acquiring', managedId: 'not-yet' } : why === 'its work cannot be read'
                    ? { kind: 'failed', managedId: 'not-yet', stateUnread: true } : { kind: 'failed', code: 'earlier_creation_not_ended' });
        } finally { await hook.unmount(); }
    });
    it('releases a failed creation through the same reviewed Delete before a replacement machine applies', async () => {
        const selection = await createManagedDraft();
        managedMachine = { id: 'replace-paid', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: selection.receipt.launch, controller: selection.receipt.controller, enrolledMachineId: 'm1', allocation: 'bound',
            resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: { nativeId: 'retained-native' } },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 4,
            preset: { id: 'preset', revision: 1, contentEncryptionMode: 'plain' }, machineSetup: { setup: { scripts: [{ body: 'echo setup' }] },
                state: 'failed', errorCode: 'setup_failed' },
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        managedDeleteSettings = ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'machines.managed.delete': ['ui'] } });
        managedActionHttp = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
            serverIdentityId: runtime.serverIdentityId, accountId: 'account-a', machineId: 'controller',
            installationId: 'installation', actionId: 'machines.managed.delete', tokenEpoch: 0,
            execute: (input, context) => {
                managedDeleteRequests.push({ actionId: 'machines.managed.delete', target: context.target, input });
                return { kind: 'accepted', managedId: 'replace-paid', intentRevision: 5, operation: { operationId: 'delete' },
                    machineReferences: { homeId: runtime.serverIdentityId, machineId: 'm1', coverage: 'complete', references: [], unavailable: [] } };
            },
        });
        const inputs = await readCurrentProjection();
        const { storage } = await import('@/sync/domains/state/storageStore');
        const scope = { serverId: runtime.serverId, accountId: 'account-a' };
        storage.getState().applySettingsForScope(scope, { ...storage.getState().settings, actionsSettingsV1: managedDeleteSettings }, 1);
        const { Modal } = await import('@/modal');
        const order: string[] = [];
        const retired = vi.fn(() => { order.push('released'); });
        const hook = await mount(inputs, {
            managedMachineSelection: selection,
            managedMachineAcquisition: { requestId: 'replaced-send', selection: selection.selection, managedId: 'replace-paid' },
            launchUserAttemptId: 'replaced-send', onLaunchUserAttemptIdChange: () => {},
            onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled: async () => {}, onManagedMachineDeleteRequested: retired,
        });
        const deletes = () => managedDeleteRequests.filter(request => request.actionId === 'machines.managed.delete');
        try {
            await act(async () => { await hook.getCurrent().handleCreateSession({ inputTextOverride: 'Held prompt' }); });
            await vi.waitFor(() => expect(hook.getCurrent().managedMachineCreationProgress)
                .toMatchObject({ kind: 'failed', code: 'setup_failed' }));
            // Declining the Delete review keeps the failed draft and its machine: nothing is replaced or removed.
            vi.mocked(Modal.confirm).mockClear();
            const answer = createDeferred<boolean>();
            vi.mocked(Modal.confirm).mockReturnValueOnce(answer.promise);
            const declined = vi.fn();
            let releasing: Promise<void> | undefined;
            await act(async () => { releasing = hook.getCurrent().releaseFailedCreationThen(declined); });
            await vi.waitFor(() => expect(Modal.confirm).toHaveBeenCalledOnce());
            // Behind the question the card no longer offers the failed try's Retry.
            expect(hook.getCurrent().managedMachineCreationProgress).toMatchObject({ kind: 'acquiring', stopping: true, managedId: 'replace-paid' });
            answer.resolve(false);
            await act(async () => { await releasing; });
            expect(declined).not.toHaveBeenCalled();
            expect(deletes()).toEqual([]);
            vi.mocked(Modal.confirm).mockResolvedValueOnce(true);
            const replaced = vi.fn(() => { order.push('replaced'); });
            await act(async () => { releasing = hook.getCurrent().releaseFailedCreationThen(replaced); });
            await vi.waitFor(() => expect(replaced).toHaveBeenCalledOnce());
            await act(async () => { await releasing; });
            expect(order).toEqual(['released', 'replaced']);
            expect(deletes()).toEqual([{ actionId: 'machines.managed.delete', target: { kind: 'machine', machineId: 'controller' },
                input: { homeId: runtime.serverIdentityId, managedId: 'replace-paid', when: 'now', expectedRevision: 4,
                    intent: 'delete', reviewedDependencies: true } }]);
            // Nothing is allocated any more: the next replacement applies at once and removes nothing.
            const next = vi.fn();
            await act(async () => { await hook.getCurrent().releaseFailedCreationThen(next); });
            expect(next).toHaveBeenCalledOnce();
            expect(deletes()).toHaveLength(1);
            expect(spawnRequests).toEqual([]);
        } finally { await hook.unmount(); }
    });
    it('shows a refused replacement Delete after prompt edits and keeps the failed draft', async () => {
        const selection = await createManagedDraft();
        const deleteReached = createDeferred<void>();
        const deleteResult = createDeferred<void>();
        managedMachine = { id: 'replace-paid', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: selection.receipt.launch, controller: selection.receipt.controller, enrolledMachineId: 'm1', allocation: 'bound',
            resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: { nativeId: 'retained-native' } },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 4,
            preset: { id: 'preset', revision: 1, contentEncryptionMode: 'plain' }, machineSetup: { setup: { scripts: [{ body: 'echo setup' }] },
                state: 'failed', errorCode: 'setup_failed' },
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        managedDeleteSettings = ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'machines.managed.delete': ['ui'] } });
        managedActionHttp = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
            serverIdentityId: runtime.serverIdentityId, accountId: 'account-a', machineId: 'controller',
            installationId: 'installation', actionId: 'machines.managed.delete', tokenEpoch: 0,
            execute: async (input, context) => {
                managedDeleteRequests.push({ actionId: 'machines.managed.delete', target: context.target, input });
                deleteReached.resolve();
                await deleteResult.promise;
                return { kind: 'refused', code: 'controller_unavailable',
                    machineReferences: { homeId: runtime.serverIdentityId, machineId: 'm1', coverage: 'complete', references: [], unavailable: [] } };
            },
        });
        const inputs = await readCurrentProjection();
        const { storage } = await import('@/sync/domains/state/storageStore');
        const scope = { serverId: runtime.serverId, accountId: 'account-a' };
        storage.getState().applySettingsForScope(scope, { ...storage.getState().settings, actionsSettingsV1: managedDeleteSettings }, 1);
        const { Modal } = await import('@/modal');
        const retired = vi.fn();
        const hook = await mount(inputs, {
            managedMachineSelection: selection,
            managedMachineAcquisition: { requestId: 'replaced-send', selection: selection.selection, managedId: 'replace-paid' },
            launchUserAttemptId: 'replaced-send', onLaunchUserAttemptIdChange: () => {},
            onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled: async () => {}, onManagedMachineDeleteRequested: retired,
        }, params => ({ ...params,
            launchIntentSignature: params.promptStore.getPrompt(),
            readLaunchIntentSignature: () => params.promptStore.getPrompt(),
        }));
        try {
            await act(async () => { await hook.getCurrent().handleCreateSession({ inputTextOverride: 'Held prompt' }); });
            await vi.waitFor(() => expect(hook.getCurrent().managedMachineCreationProgress)
                .toMatchObject({ kind: 'failed', code: 'setup_failed' }));
            hook.params.promptStore.setPrompt('Edited before replacement');
            vi.mocked(Modal.confirm).mockResolvedValueOnce(true);
            const replaced = vi.fn();
            let releasing: Promise<void> | undefined;
            await act(async () => { releasing = hook.getCurrent().releaseFailedCreationThen(replaced); });
            await deleteReached.promise;
            await act(async () => {
                hook.params.promptStore.setPrompt('Preserve edits made during Delete too');
                await hook.rerender({ ...hook.params });
            });
            await act(async () => { deleteResult.resolve(); await releasing; });
            expect(replaced).not.toHaveBeenCalled();
            expect(retired).not.toHaveBeenCalled();
            expect(hook.params.promptStore.getPrompt()).toBe('Preserve edits made during Delete too');
            expect(hook.params.managedMachineAcquisition?.managedId).toBe('replace-paid');
            expect(hook.getCurrent().managedMachineCreationProgress)
                .toMatchObject({ kind: 'failed', code: 'controller_unavailable' });
            expect(spawnRequests).toEqual([]);
        } finally { deleteResult.resolve(); await hook.unmount(); }
    });
    it.each(['before Send', 'during launch preparation'] as const)('retains the authored draft and refuses spawn when inherited purpose authority withdraws %s', async phase => {
        const inputs = await readCurrentProjection();
        const { storage } = await import('@/sync/domains/state/storageStore');
        const { applyConnectedAccountCatalogSnapshot } = await import('@/sync/store/settings/connectedAccountCatalogSnapshot');
        const { useNewSessionConnectedServices } = await import('../modules/useNewSessionConnectedServices');
        const scope = { serverId: runtime.serverId, accountId: 'account-a' };
        const declarations = inputs?.mergedProviderProjectionById[agentId]?.connectedAccounts;
        if (!declarations) throw new Error('Expected actual projected Connected Account purpose');
        applyConnectedAccountCatalogSnapshot(scope, 'purposes', { status: 'ready', revision: 1,
            record: { key: 'purposes', value: { v: 1, bindings: [] } } }, true);
        const defaults = await renderHook(() => useNewSessionConnectedServices({
            agentCore: null, defaultAuthAgentId: agentId, defaultAuthConsumer: identity, connectedAccounts: declarations,
            agentOptionState: null, settings: storage.getState().settings,
            targetServerId: runtime.serverId, router: { push() {} }, setAgentOptionStateForCurrentAgent() {},
        }), { wrapper: runtime.Wrapper });
        const params = { agentNewSessionOptions: null,
            requireConnectedAccountDefaultsReady: defaults.getCurrent().requireConnectedAccountDefaultsReady };
        const attempts: NewSessionLaunchAttempt[] = [];
        const hook = await mount(inputs, { ...params,
            // An enrolled managed guest is an ordinary shared Machine target,
            // with no new-machine selection or acquisition continuation.
            selectedMachine: createMachineFixture({ id: 'm1', isShared: true, access: {
                custodian: { accountId: 'guest-owner', displayName: 'Guest owner' },
                role: 'use', resourceMode: 'plain', accessState: 'ready',
            } }),
            managedMachineSelection: null, managedMachineAcquisition: null,
            onLaunchAttemptChange: attempt => {
                if (!attempt) return;
                attempts.push(attempt);
                if (phase === 'during launch preparation' && attempt.status === 'idle') {
                    applyConnectedAccountCatalogSnapshot(scope, 'purposes', { status: 'unavailable', reason: 'account-mode-mismatch' }, true);
                }
            },
        });
        hook.params.promptStore.setPrompt('Keep this authored work');
        const settlements: unknown[] = [];
        try {
            expect(defaults.getCurrent().connectedAccountDefaultsStatus).toBe('ready');
            // A forbidden dispatch still settles through the real public daemon
            // response, so the missing admission guard cannot hang the fixture.
            spawnResult.resolve({ type: 'error', code: 'target_unavailable', retryable: false });
            await act(async () => {
                if (phase === 'before Send') applyConnectedAccountCatalogSnapshot(scope, 'purposes', { status: 'unavailable', reason: 'account-mode-mismatch' }, true);
                const send = hook.getCurrent().handleCreateSession({ onAfterCreatedSettled: value => { settlements.push(value); } });
                await send;
            });
            expect(spawnRequests).toEqual([]);
            expect(settlements).toEqual([{ status: 'rejected' }]);
            expect(attempts.map(attempt => attempt.status)).not.toContain('spawning');
            expect(hook.params.setIsCreating).not.toHaveBeenLastCalledWith(true);
            expect(hook.params.promptStore.getPrompt()).toBe('Keep this authored work');
        } finally { await hook.unmount(); await defaults.unmount(); }
    });
    it.each([['keep', 'account-a'], ['stop', 'account-a'], ['delete', 'account-a'], ['stop', 'alice'], ['delete', 'alice']] as const)(
        'settles the admitted managed Bot %s Home retention with controller custodian %s before finalizing its creation draft', async (effect, custodianAccountId) => {
        const selection = await createManagedDraft(effect);
        const promptStack = [{ id: 'session.instructions',
            ref: { kind: 'doc', serverId: runtime.serverId, artifactId: 'scope-bot-instructions' },
            enabled: true, required: true, placement: 'system_append' }] as const;
        const initialSessionFacts = { bot: { kind: 'bot' }, createdAsBot: true } as const;
        const { buildNewSessionAuthoringDraftFromResolvedInputs } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
        const authoringDraft = buildNewSessionAuthoringDraftFromResolvedInputs({
            sessionName: 'Scoped helper', initialSessionFacts, memoryEnabled: false, promptStack,
            executionTarget: { kind: 'machine', target: { serverId: runtime.serverId, machineId: 'm1' } },
            directory: '/tmp', prompt: '', agentTarget, connectedServices: null,
        });
        managedMachine = { id: 'paid', homeId: runtime.serverIdentityId, custodianAccountId,
            launch: selection.receipt.launch, controller: selection.receipt.controller, enrolledMachineId: 'm1', allocation: 'bound',
            resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: {} }, creationState: 'active',
            desired: 'start', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        if (effect !== 'keep') managedMachine = { ...managedMachine, creationScopeRetention: { effect } };
        const settlements: unknown[] = [];
        const completedCallbacks: string[] = [];
        const launchFailures: string[] = [];
        let hook: Awaited<ReturnType<typeof mount>>;
        hook = await mount(await readCurrentProjection(), { managedMachineSelection: selection, authoringDraft,
            managedMachineAcquisition: { requestId: 'scope-send', selection: selection.selection, managedId: 'paid' },
            onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled: async () => {},
            onLaunchAttemptChange: attempt => { if (attempt) launchFailures.push(...Object.values(attempt.phaseErrors).map(error => error.message)); } });
        try {
            let send: Promise<void> | undefined;
            await act(async () => { send = startCreation(hook, { initialMessage: 'skip',
                deferAcceptedDraftClearToDocument: true,
                afterCreated: async created => {
                    expect(scopeRules.size).toBe(0);
                    expect(managedMachine?.creationScopeRetention).toEqual(effect === 'keep' ? undefined
                        : { effect, source: { kind: 'session', sessionId: created.sessionId } });
                    await hook.rerender({ ...hook.params, managedMachineSelection: null }); completedCallbacks.push(created.sessionId);
                },
                onAfterCreatedSettled: settlement => { settlements.push(settlement); } }); });
            await vi.waitFor(() => expect(spawnRequests).toHaveLength(1));
            expect(spawnRequests[0]).toMatchObject({ title: 'Scoped helper', identity: initialSessionFacts,
                memoryEnabled: false, promptStack, managedCreation: { homeId: managedMachine.homeId,
                    managedId: managedMachine.id, controller: managedMachine.controller } });
            const { storage } = await import('@/sync/domains/state/storageStore');
            storage.getState().applySessions([createSessionFixture({ id: 'created-session', serverId: runtime.serverId,
                metadata: { machineId: 'm1', path: '/tmp', host: 'test' } })]);
            // The Home birth owner attaches the accepted Session to the acquisition's retention choice.
            if (effect !== 'keep') managedMachine = { ...managedMachine, creationScopeRetention: {
                effect, source: { kind: 'session', sessionId: 'created-session' },
            } };
            spawnResult.resolve(SessionSpawnNewResultV1Schema.parse({ type: 'success', disposition: 'created', sessionId: 'created-session',
                executionTarget: { serverId: runtime.serverId, machineId: 'm1' },
                organizationPlacement: { folderId: null, tagIds: [] }, initialInput: { status: 'notRequested' } }));
            // The completion callback owns its rerender act; an outer act would
            // defer its draft retirement until after the continuation checked it.
            await send;
            expect({ completedCallbacks, launchFailures, settlements }).toEqual({
                completedCallbacks: ['created-session'], launchFailures: [],
                settlements: [{ status: 'accepted', sessionId: 'created-session' }],
            });
            expect(hook.getCurrent().managedMachineCreationProgress.kind).not.toBe('failed');
        } finally { await hook.unmount(); }
    });
    it.each([
        { change: 'the computer reports another home folder', opens: true },
        { change: 'the person chooses another folder', opens: false },
    ])('opens the Session started in ~ unless its place was changed: $change', async ({ opens }) => {
        const machine = createMachineFixture({ id: 'm1', storageMode: 'plain' });
        const metadata = { host: 'new-computer', platform: 'linux', happyCliVersion: '0.3.0', happyHomeDir: '/home/first/.happier', homeDir: '/home/first' };
        const hook = await mount(await readCurrentProjection(), { selectedPath: '~', selectedMachine: { ...machine, metadata } });
        const created: string[] = [];
        try {
            let send: Promise<void> | undefined;
            await act(async () => { send = startCreation(hook, { initialMessage: 'skip',
                afterCreated: async session => { created.push(session.sessionId); } }); });
            await vi.waitFor(() => expect(spawnRequests).toHaveLength(1));
            await hook.rerender({ ...hook.params, ...(opens
                ? { selectedMachine: { ...machine, metadata: { ...metadata, homeDir: '/home/second' } } }
                : { selectedPath: '~/elsewhere' }) });
            const { storage } = await import('@/sync/domains/state/storageStore');
            storage.getState().applySessions([createSessionFixture({ id: 'created-session', serverId: runtime.serverId,
                metadata: { machineId: 'm1', path: '/home/first', host: 'new-computer' } })]);
            spawnResult.resolve({ type: 'success', disposition: 'created', sessionId: 'created-session',
                executionTarget: { serverId: runtime.serverId, machineId: 'm1' },
                organizationPlacement: { folderId: null, tagIds: [] }, initialInput: { status: 'notRequested' } });
            await act(async () => { await send; });
            expect(created).toEqual(opens ? ['created-session'] : []);
        } finally { await hook.unmount(); }
    });

    it('keeps post-create follow-up alive across route unmount and retires it with the captured Account', async () => {
        const hook = await mount(await readCurrentProjection());
        const entered = createDeferred<void>();
        const release = createDeferred<void>();
        let cancelled = false;
        try {
            await act(async () => { hook.getCurrent().handleCreateSession({ initialMessage: 'skip',
                afterCreated: async created => {
                    created.signal?.addEventListener('abort', () => { cancelled = true; release.resolve(); }, { once: true });
                    entered.resolve();
                    await release.promise;
                },
            }); });
            await vi.waitFor(() => expect(spawnRequests).toHaveLength(1));
            const { storage } = await import('@/sync/domains/state/storageStore');
            storage.getState().applySessions([createSessionFixture({ id: 'created-session', serverId: runtime.serverId,
                metadata: { machineId: 'm1', path: '/tmp', host: 'test' } })]);
            spawnResult.resolve({ type: 'success', disposition: 'created', sessionId: 'created-session',
                executionTarget: { serverId: runtime.serverId, machineId: 'm1' },
                organizationPlacement: { folderId: null, tagIds: [] }, initialInput: { status: 'notRequested' } });
            await entered.promise;
            await hook.unmount();
            expect(cancelled).toBe(false);
            const { TokenStorage } = await import('@/auth/storage/tokenStorage');
            const token = `e30.${Buffer.from(JSON.stringify({ sub: 'account-b', jti: 'retired-follow-up' })).toString('base64url')}.signature`;
            await TokenStorage.setCredentialsForServerUrl('https://session-pane.test', { serverId: runtime.serverId }, { token });
            expect(cancelled).toBe(true);
        } finally { release.resolve(); await hook.unmount(); }
    });

    it.each(['deletes the computer', 'deletes the computer after the composer closed', 'is refused after the composer closed',
        'keeps the computer', 'is too late', 'is too late in a reopened app'] as const)('stops a creation at its controller when Cancel is pressed and the person %s', async choice => {
        const selection = await createManagedDraft();
        managedMachine = {
            id: 'cancel-paid', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: selection.receipt.launch, controller: selection.receipt.controller,
            allocation: 'bound', resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: { nativeId: 'retained-native' } },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
        };
        const made = managedMachine;
        const tooLate = choice.startsWith('is too late');
        const closes = choice.endsWith('after the composer closed');
        const deletes = choice.startsWith('deletes the computer');
        const { readPresentationNotices, retirePresentationNotice } = await import('@/components/sessions/presentation/presentationNotices');
        retirePresentationNotice();
        managedStop = { requests: [], settled: createDeferred<void>(), ...(tooLate ? { childSessionId: 'created-session' } : {}) };
        managedDeleteSettings = ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'machines.managed.delete': ['ui'] } });
        managedActionHttp = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
            serverIdentityId: runtime.serverIdentityId, accountId: 'account-a', machineId: 'controller',
            installationId: 'installation', actionId: 'machines.managed.delete', tokenEpoch: 0,
            execute: (input, context) => {
                managedDeleteRequests.push({ actionId: 'machines.managed.delete', target: context.target, input });
                if (!deletes) return { kind: 'refused', code: 'native_resource_unavailable' };
                managedMachine = { ...made, desired: 'delete', intentRevision: 2 };
                return { kind: 'accepted', managedId: 'cancel-paid', intentRevision: 2, operation: { operationId: 'delete' },
                    machineReferences: { homeId: runtime.serverIdentityId, machineId: null, coverage: 'complete', references: [], unavailable: [] } };
            },
        });
        const inputs = await readCurrentProjection();
        const { storage } = await import('@/sync/domains/state/storageStore');
        storage.getState().applySettingsForScope({ serverId: runtime.serverId, accountId: 'account-a' },
            { ...storage.getState().settings, actionsSettingsV1: managedDeleteSettings }, 1);
        const { Modal } = await import('@/modal');
        const { t } = await import('@/text');
        vi.mocked(Modal.alert).mockClear();
        const { readManagedMachineSelectionName } = await import('@/sync/domains/state/newSessionManagedMachineDraft');
        const deletedNotice = t('managedMachines.creation.deleted', { name: readManagedMachineSelectionName(selection) ?? t('managedMachines.picker.newMachine') });
        vi.mocked(Modal.confirm).mockResolvedValue(false);
        const retired = vi.fn();
        const enrolled = vi.fn(async () => {});
        let released = false;
        const hook = await mount(inputs, {
            managedMachineSelection: selection, selectedMachineId: null, selectedMachine: null,
            managedMachineAcquisition: { requestId: 'cancel-send', selection: selection.selection,
                managedId: 'cancel-paid', operation: { operationId: 'bot-install' } },
            onManagedMachineAcquisitionChange: value => { released = value === null; }, onManagedMachineEnrolled: enrolled, onManagedMachineDeleteRequested: retired,
        });
        let send: Promise<void> | undefined;
        try {
            hook.params.promptStore.setPrompt('Held prompt');
            if (choice !== 'is too late in a reopened app') {
                await act(async () => { send = startCreation(hook, { inputTextOverride: 'Held prompt' }); });
                await vi.waitFor(() => expect(hook.getCurrent().managedMachineCreationProgress).toMatchObject({ kind: 'acquiring', managedId: 'cancel-paid' }));
            }
            // Only a computer that joined is asked about.
            if (choice === 'keeps the computer') managedMachine = { ...made, enrolledMachineId: 'm1' };
            await act(async () => { hook.getCurrent().cancelManagedMachineCreation(); });
            await vi.waitFor(() => expect(hook.getCurrent().managedMachineCreationProgress).toMatchObject({ kind: 'acquiring', stopping: true }));
            // Writing on while it stops keeps the stop.
            hook.params.promptStore.setPrompt('Held prompt, edited');
            await vi.waitFor(() => expect(managedStop?.requests).toEqual([{ operationId: 'bot-install' }]));
            expect(Modal.confirm).not.toHaveBeenCalled();
            expect(retired).not.toHaveBeenCalled();
            if (closes) {
                // A narrower window shows another composer, and the old one goes while it stops.
                await hook.unmount();
                await act(async () => { managedStop!.settled.resolve(); await send; });
                expect(Modal.confirm).not.toHaveBeenCalled();
                expect(readPresentationNotices().map(notice => notice.message)).toEqual(deletes ? [deletedNotice] : []);
                expect(managedDeleteRequests).toHaveLength(1);
                expect(vi.mocked(Modal.alert).mock.calls).toEqual(deletes ? [] : [[expect.any(String), expect.any(String)]]);
                expect(spawnRequests).toEqual([]);
                // The draft belongs to the composer now shown.
                expect(retired).not.toHaveBeenCalled();
                return;
            }
            await act(async () => { managedStop!.settled.resolve(); await send; });
            expect(spawnRequests).toEqual([]);
            if (tooLate) {
                await vi.waitFor(() => expect(enrolled).toHaveBeenCalledOnce());
                expect(Modal.confirm).not.toHaveBeenCalled();
                expect(managedDeleteRequests).toEqual([]);
                expect(Modal.alert).toHaveBeenCalledWith(t('managedMachines.creation.startedTooLateTitle'), t('managedMachines.creation.startedTooLateBody'));
                expect(enrolled).toHaveBeenCalledOnce();
                return;
            }
            if (deletes) expect(Modal.confirm).not.toHaveBeenCalled();
            else expect(Modal.confirm).toHaveBeenCalledExactlyOnceWith(t('managedMachines.actions.deleteMachine'), expect.any(String),
                expect.objectContaining({ cancelText: t('common.keep'), confirmText: t('common.delete') }));
            // The card is gone, so the person is told what went with it.
            expect(readPresentationNotices().map(notice => notice.message)).toEqual(deletes ? [deletedNotice] : []);
            expect(managedDeleteRequests).toHaveLength(choice === 'deletes the computer' ? 1 : 0);
            expect(retired).toHaveBeenCalledTimes(choice === 'deletes the computer' ? 1 : 0);
            // The draft lets go of a computer that is deleted.
            if (released) await hook.rerender({ ...hook.params, managedMachineAcquisition: null });
            expect(hook.getCurrent().managedMachineCreationProgress).toMatchObject(choice === 'deletes the computer'
                ? { kind: 'idle' } : { kind: 'failed', code: 'creation_canceled', managedId: 'cancel-paid', stoppedByPerson: true });
            expect(enrolled).not.toHaveBeenCalled();
            expect(hook.params.promptStore.getPrompt()).toBe('Held prompt, edited');
        } finally {
            retirePresentationNotice();
            managedStop.settled.resolve();
            spawnResult.resolve({ type: 'error', code: 'target_unavailable', retryable: false });
            await act(async () => { await send; });
            await hook.unmount();
        }
    });

    it('installs the same computer again after a failed installation and starts the Session with the present draft', async () => {
        const selection = await createManagedDraft();
        const resource = { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: { nativeId: 'retained-native' } };
        const failed: ManagedMachineV1 = { id: 'half-installed', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: selection.receipt.launch, controller: selection.receipt.controller, allocation: 'bound', resource,
            bootstrapInstalled: true, creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 3,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        managedMachine = failed;
        managedFailedOperationId = 'bot-install';
        const retries: unknown[] = [];
        managedActionHttp = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
            serverIdentityId: runtime.serverIdentityId, accountId: 'account-a', machineId: 'controller',
            installationId: 'installation', actionId: 'machines.managed.bootstrap.retry', tokenEpoch: 0,
            execute: input => {
                retries.push(input);
                managedOperationSettled = true;
                return { managedId: failed.id, operation: { operationId: 'install-again' } };
            },
        });
        let acquisition: import('@/sync/domains/state/newSessionManagedMachineDraft').ManagedMachineAcquisitionDraft | null = { requestId: 'failed-send', selection: selection.selection,
            managedId: failed.id, operation: { operationId: 'bot-install' } };
        const { actionOperationStore } = await import('@/sync/domains/actionOperations/actionOperationStore');
        const hook = await mount(await readCurrentProjection(), {
            managedMachineSelection: selection, managedMachineAcquisition: acquisition,
            onManagedMachineAcquisitionChange: value => { acquisition = value; }, onManagedMachineEnrolled: async () => { managedActionHttp = null; await serveOwnMachineSpawnAdmission(); },
        });
        let started: Promise<void> | undefined;
        try {
            hook.params.promptStore.setPrompt('Held prompt');
            await act(async () => { actionOperationStore.mergeSnapshots({ serverId: runtime.serverId, snapshots: [{
                version: 1, operationId: 'bot-install', revision: 2, actionId: 'machines.managed.acquire', state: 'failed',
                scope: { accountId: 'account-a', machineId: 'controller' }, title: 'Install', createdAt: 1, startedAt: 1, settledAt: 2,
                cancellation: 'supported', error: { errorCode: 'installation_failed', error: 'installation_failed' },
                domainRef: { kind: 'managedMachine', id: failed.id, resource, controller: failed.controller },
            }] }); });
            await vi.waitFor(() => expect(hook.getCurrent().managedMachineCreationProgress)
                .toMatchObject({ kind: 'failed', managedId: failed.id }));
            expect(hook.getCurrent().retryManagedMachineCreation).toBe('send');
            // The card reads what the computer costs from its own row, so it says so after a reload too.
            const { presentNewSessionManagedRun } = await import('./screenModel/newSessionManagedRun');
            const { t } = await import('@/text');
            const billed = { ...selection, receipt: { ...selection.receipt, billing: { location: 'cloud' as const, stoppedBilling: 'unknown' as const } } };
            expect(presentNewSessionManagedRun({ selection: billed, acquisition, select: () => {}, progress: hook.getCurrent().managedMachineCreationProgress,
                retainedMachine: hook.getCurrent().retainedManagedMachine ?? undefined })).toMatchObject({
                failure: { cause: expect.stringContaining(t('managedMachines.creation.interruptedMayBill')) } });
            hook.params.promptStore.setPrompt('Edited after the failure');
            await act(async () => { started = startCreation(hook, {}); });
            await vi.waitFor(() => expect(spawnRequests, JSON.stringify({ retries, progress: hook.getCurrent().managedMachineCreationProgress })).toHaveLength(1));
            expect(retries).toEqual([{ homeId: failed.homeId, managedId: failed.id, expectedIntentRevision: 3 }]);
            expect(managedAcquireRequests).toEqual([]);
            expect(acquisition).toMatchObject({ requestId: 'failed-send', managedId: failed.id, operation: { operationId: 'install-again' } });
            expect(spawnRequests[0]).toMatchObject({ executionTarget: { machineId: 'm1' }, initialInput: { text: 'Edited after the failure' } });
        } finally {
            spawnResult.resolve({ type: 'error', code: 'target_unavailable', retryable: false });
            await act(async () => { await started; });
            await hook.unmount();
        }
    });

    it('shows a computer that is ready as ready when its draft is opened again', async () => {
        const selection = await createManagedDraft();
        managedMachine = { id: 'joined', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: selection.receipt.launch, controller: selection.receipt.controller, allocation: 'bound',
            resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: { nativeId: 'retained-native' } },
            bootstrapInstalled: true, enrolledMachineId: 'm1', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        const { actionOperationStore } = await import('@/sync/domains/actionOperations/actionOperationStore');
        const hook = await mount(await readCurrentProjection(), { managedMachineSelection: selection,
            managedMachineAcquisition: { requestId: 'first-send', selection: selection.selection, managedId: 'joined', operation: { operationId: 'bot-install' } },
            onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled: async () => {} });
        try {
            await act(async () => { actionOperationStore.mergeSnapshots({ serverId: runtime.serverId, snapshots: [{
                version: 1, operationId: 'bot-install', revision: 2, actionId: 'machines.managed.acquire', state: 'succeeded',
                scope: { accountId: 'account-a', machineId: 'controller' }, title: 'Install', createdAt: 1, startedAt: 1, settledAt: 2,
                cancellation: 'supported',
            }] }); });
            await vi.waitFor(() => expect(hook.getCurrent().managedMachineCreationProgress)
                .toEqual({ kind: 'ready', managedId: 'joined', machineId: 'm1' }));
        } finally { await hook.unmount(); }
    });

    // Every state a Retry can meet on a computer that joined, through the real settle, run and start. The states before
    // it joined are 'sends ... for an earlier try', 'sends no second request beside' and the two tests around this one.
    const over = { settledAt: 2 };
    const failedStart = (errorCode: string, details?: unknown) => ({ ...over, state: 'failed', error: { errorCode, error: errorCode, ...(details ? { details } : {}) } });
    const guestRefusal = { kind: 'managedAgentStart', machineId: 'm1', agentId: 'claude' };
    it.each([
        { left: 'its start failed before it reached the computer', operation: failedStart('plugin_action_execution_failed'), expected: 'sameKey' },
        { left: 'the computer refused its start', operation: failedStart('agent_cli_missing', guestRefusal), expected: 'newKey' },
        { left: 'its creation was cancelled', operation: { ...over, state: 'cancelled' }, expected: 'newKey' },
        { left: 'the answer to its start was lost', operation: failedStart('outcome_unknown', guestRefusal), expected: 'sameKey' },
        { left: 'its controller no longer knows the creation', operation: { kind: 'not_found' }, expected: 'sameKey' },
        { left: 'its creation succeeded without a Session', operation: { ...over, state: 'succeeded' }, expected: 'sameKey' },
        { left: 'the computer refused its Session after that', operation: { ...over, state: 'succeeded' }, letGo: true, expected: 'newKey' },
        { left: 'its creation succeeded with a Session', operation: { ...over, state: 'succeeded' }, child: true, expected: 'opens' },
        { left: 'the answer was lost and its Session exists', operation: failedStart('outcome_unknown'), session: true, expected: 'opens' },
        { left: 'its controller forgot it and its Session exists', operation: { kind: 'not_found' }, session: true, expected: 'opens' },
        { left: 'it was put to sleep since', operation: failedStart('plugin_action_execution_failed'), asleep: true, expected: 'sameKey' },
        { left: 'its creation still runs', operation: { state: 'running' }, expected: 'waits' },
        { left: 'its controller does not answer', operation: null, expected: 'waits' },
    ])('goes on with a joined computer after a reload when $left: $expected', async ({ operation, expected, child, session, asleep, letGo }) => {
        const selection = await createManagedDraft();
        const resource = { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: { nativeId: 'retained-native' } };
        managedMachine = { id: 'joined', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: selection.receipt.launch, controller: selection.receipt.controller, allocation: 'bound', resource,
            bootstrapInstalled: true, enrolledMachineId: 'm1', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            ...(asleep ? { observation: { availability: 'present', power: 'suspended', storage: 'retained', observedAt: 2 } } : {}),
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        managedOperationUnreadable = operation === null;
        managedFirstOperation = operation && { ...operation, ...(child ? { domainRef: { kind: 'managedMachine', id: 'joined', resource,
            controller: managedMachine.controller, childSessionId: 'created-session' } } : {}) };
        managedSessionLeft = session ? 'created-session' : null;
        managedActionHttp = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
            serverIdentityId: runtime.serverIdentityId, accountId: 'account-a', machineId: 'controller',
            installationId: 'installation', actionId: 'machines.managed.acquire', tokenEpoch: 0,
            execute: input => { managedAcquireRequests.push(input); return null; } });
        const onManagedMachineEnrolled = vi.fn(async (_machineId: string, _signal: AbortSignal, options?: Readonly<{ asleep?: boolean }>) => {
            // This computer never tells its Agents, and a Session that exists needs none of them.
            if (expected === 'opens' && !options?.asleep) await new Promise(() => {});
            managedActionHttp = null;
            await serveOwnMachineSpawnAdmission();
            // Nobody can read the Agents of a sleeping computer; the start itself wakes it.
            if (asleep) await hook.rerender({ ...hook.params, daemonMergedProjectionInputs: null });
        });
        const afterCreated = vi.fn();
        const hook = await mount(await readCurrentProjection(), { managedMachineSelection: selection,
            managedMachineAcquisition: { requestId: 'first-send', selection: selection.selection, managedId: 'joined', operation: { operationId: 'bot-install' } },
            // The draft keeps the attempt it sent until that one ended without a Session.
            launchUserAttemptId: letGo ? null : 'first-send',
            // An Agent with its own installer, which only a start may ask about.
            ...(expected === 'opens' ? { agentType: 'claude', staticAgentId: 'claude', runtimeCarrierAgentId: 'claude',
                backendTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } } as const : {}),
            onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled });
        let started: Promise<void> | undefined;
        try {
            hook.params.promptStore.setPrompt('Written after the reload');
            // Two quick presses are one Retry.
            await act(async () => { started = startCreation(hook, { afterCreated }); void hook.getCurrent().handleCreateSession(); });
            const { Modal } = await import('@/modal');
            const state = () => JSON.stringify({ progress: hook.getCurrent().managedMachineCreationProgress, spawns: spawnRequests.length,
                stopped: hook.getCurrent().launchPreparationFailure, alerts: vi.mocked(Modal.alert).mock.calls.map(call => call.slice(0, 2)) });
            if (expected === 'waits') {
                await act(async () => { await started; });
                expect(onManagedMachineEnrolled, state()).not.toHaveBeenCalled();
                expect(spawnRequests).toEqual([]);
            } else if (expected === 'opens') {
                await vi.waitFor(() => expect(afterCreated, state()).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'created-session' })));
                expect(spawnRequests).toEqual([]);
                expect(Modal.confirm).not.toHaveBeenCalled();
            } else {
                await vi.waitFor(() => expect(spawnRequests, state()).toHaveLength(1));
                expect(spawnRequests[0]).toMatchObject({ executionTarget: { machineId: 'm1' }, initialInput: { text: 'Written after the reload' } });
                if (expected === 'sameKey') expect(spawnRequests[0]!.creationKey).toBe('manual:first-send');
                // The computer keeps a refused start under its key and takes no other content for it.
                else expect(spawnRequests[0]!.creationKey).not.toBe('manual:first-send');
            }
            if (session) expect(managedSessionLookups).toEqual([{ tags: [deriveSessionCreationTagV1({ callerCreationNamespace: 'user', creationKey: 'manual:first-send' })] }]);
            // The computer exists: the request that made it is never sent again.
            expect(managedAcquireRequests).toEqual([]);
        } finally {
            spawnResult.resolve({ type: 'error', code: 'target_unavailable', retryable: false });
            await act(async () => { await started; });
            await hook.unmount();
        }
    });

    it('starts the Session on the computer it installed again from a Preset after a reload, as the first Send would have', async () => {
        const { Modal } = await import('@/modal');
        const { projectManagedMachinePresetForRecipientV1, replaceManagedMachinePresetLaunchNameV1 } = await import('@happier-dev/protocol/machines/managed/managedMachinePresetContentV1');
        const { createManagedMachineSelectionDraft } = await import('@/sync/domains/state/newSessionManagedMachineDraft');
        const { buildNewSessionAuthoringDraftFromResolvedInputs } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
        const { buildManagedSessionDefaultsContext } = await import('@happier-dev/protocol/teams/managedDefaults');
        const { receipt } = await createManagedDraft();
        const homeId = runtime.serverIdentityId;
        const selection = createManagedMachineSelectionDraft({ selection: { kind: 'preset', homeId, id: 'preset', revision: 1 }, receipt });
        // The row Home keeps for a Preset says nothing of the computer until this App opens its content.
        const content = replaceManagedMachinePresetLaunchNameV1({ presetId: 'preset', mode: 'plain', launchName: 'Guest',
            content: { t: 'plain', v: { v: 1, name: 'Work computer', launch: receipt.launch, projectFiles: { kind: 'copy_once' } } },
            nativeResult: { kind: 'bound', resource: { contributionRef: receipt.launch.provider, schemaVersion: 1, value: { nativeId: 'retained-native' } } } });
        managedPresetContent = projectManagedMachinePresetForRecipientV1({ content, recipients: [], recipientAccountId: 'account-a' });
        managedMachine = { id: 'half-installed', homeId, custodianAccountId: 'account-a', controller: receipt.controller,
            preset: { id: 'preset', revision: 1, contentEncryptionMode: 'plain' }, allocation: 'bound', creationState: 'active',
            desired: 'start', desiredWhen: 'now', intentRevision: 3, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        managedFailedOperationId = 'bot-install';
        const retries: unknown[] = [];
        managedActionHttp = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
            serverIdentityId: homeId, accountId: 'account-a', machineId: 'controller',
            installationId: 'installation', actionId: 'machines.managed.bootstrap.retry', tokenEpoch: 0,
            execute: input => {
                retries.push(input);
                managedOperationSettled = true;
                return { managedId: 'half-installed', operation: { operationId: 'install-again' } };
            },
        });
        const claude = { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } as const;
        const placement = { kind: 'preset', homeId, presetId: 'preset' } as const;
        const authoringDraft = buildNewSessionAuthoringDraftFromResolvedInputs({ directory: '/tmp', prompt: 'Written after the reload',
            agentTarget: claude, sessionPlacement: placement, executionTarget: { kind: 'machine', target: { serverId: runtime.serverId, machineId: 'm1' } },
            permissionMode: 'default', connectedServices: null });
        // Mounting it with the stored creation only is the reopened App: nothing of the first request is in memory.
        const hook = await mount(await readCurrentProjection(), {
            managedMachineSelection: selection, authoringDraft,
            managedMachineAcquisition: { requestId: 'failed-send', selection: selection.selection, managedId: 'half-installed', operation: { operationId: 'bot-install' } },
            agentType: 'claude', staticAgentId: 'claude', runtimeCarrierAgentId: 'claude', backendTarget: claude, spawnBackendTarget: claude,
            managedDefaultsContext: buildManagedSessionDefaultsContext({}), managedDefaultsAuthoredChoices: { sessionPlacement: placement },
            onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled: async () => { managedActionHttp = null; await serveOwnMachineSpawnAdmission(); },
        });
        let started: Promise<void> | undefined;
        try {
            hook.params.promptStore.setPrompt('Written after the reload');
            // Two quick presses are one Retry.
            await act(async () => { started = startCreation(hook, {}); void hook.getCurrent().handleCreateSession(); });
            await vi.waitFor(() => expect(spawnRequests, JSON.stringify({ retries, progress: hook.getCurrent().managedMachineCreationProgress,
                alerts: vi.mocked(Modal.alert).mock.calls })).toHaveLength(1));
            expect(retries).toEqual([{ homeId, managedId: 'half-installed', expectedIntentRevision: 3 }]);
            expect(managedAcquireRequests).toEqual([]);
            expect(spawnRequests).toEqual([expect.objectContaining({
                executionTarget: { serverId: runtime.serverId, machineId: 'm1' },
                managedCreation: { homeId, managedId: 'half-installed', controller: receipt.controller },
                sessionPlacement: { kind: 'managed', projectFiles: { kind: 'copy_once' } },
                initialInput: expect.objectContaining({ text: 'Written after the reload' }),
                agentInstallConsent: { vendorRecipe: true },
            })]);
            // The start is the reviewed one going on, so the computer is told the person confirmed it and nothing is asked.
            expect(Modal.confirm).not.toHaveBeenCalled();
            expect(spawnConfirmations).toEqual([expect.objectContaining({ actionId: 'session.spawn_new', inputDigest: expect.any(String) })]);
        } finally {
            spawnResult.resolve({ type: 'error', code: 'target_unavailable', retryable: false });
            await act(async () => { await started; });
            await hook.unmount();
        }
    });

    it('retires the selected Stop binding when the original Home Account is replaced after enrollment and before Session acceptance', async () => {
        const selection = await createManagedDraft('stop');
        managedMachine = { id: 'credential-paid', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: selection.receipt.launch, controller: selection.receipt.controller, enrolledMachineId: 'm1', allocation: 'bound',
            resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: { nativeId: 'retained-native' } },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        const originalMachine = managedMachine;
        const attempts: NewSessionLaunchAttempt[] = [];
        const completedCallbacks: string[] = [];
        const settlements: unknown[] = [];
        const setIsCreating = vi.fn();
        const hook = await mount(await readCurrentProjection(), {
            managedMachineSelection: selection,
            managedMachineAcquisition: { requestId: 'credential-send', selection: selection.selection, managedId: 'credential-paid' },
            onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled: async () => {},
            onLaunchAttemptChange: attempt => { if (attempt) attempts.push(attempt); },
            setIsCreating,
        });
        let send: Promise<void> | undefined;
        try {
            await act(async () => { send = startCreation(hook, { initialMessage: 'skip',
                deferAcceptedDraftClearToDocument: true,
                afterCreated: async created => { completedCallbacks.push(created.sessionId); },
                onAfterCreatedSettled: settlement => { settlements.push(settlement); },
            }); });
            await vi.waitFor(() => expect(spawnRequests).toHaveLength(1));
            expect(scopeRules.size).toBe(0);

            // The selected binding awaits the actual Session receipt. Replace the
            // Account through secure storage, without switching the
            // focused Home: the Home leaves its previous Account at once.
            const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
            const focusedLifetime = captureActiveServerAccountScopeLifetime();
            if (!focusedLifetime) throw new Error('Expected the original Home Account lifetime');
            const { TokenStorage } = await import('@/auth/storage/tokenStorage');
            const token = `e30.${Buffer.from(JSON.stringify({ sub: 'account-b', jti: 'replacement-bearer' })).toString('base64url')}.signature`;
            await act(async () => {
                expect(await TokenStorage.setCredentialsForServerUrl('https://session-pane.test', { serverId: runtime.serverId }, { token })).toBe(true);
            });
            expect(focusedLifetime.isCurrent()).toBe(false);
            // Retiring the Account aborts the in-flight request, so the Session receipt never
            // reaches this attempt even though the daemon finishes the admitted spawn. The
            // attempt must leave `spawning` with its typed retired outcome, not wait for it.
            spawnResult.resolve({ type: 'success', disposition: 'created', sessionId: 'created-session',
                executionTarget: { serverId: runtime.serverId, machineId: 'm1' },
                organizationPlacement: { folderId: null, tagIds: [] }, initialInput: { status: 'notRequested' } });
            await act(async () => { await send; });

            expect(attempts.at(-1)).toMatchObject({ createdSessionId: null, status: 'failed_fatal',
                phaseErrors: { spawning: { message: 'continuation_retired', retryable: false } } });
            expect(setIsCreating).toHaveBeenLastCalledWith(false);
            expect(scopeRules.size).toBe(0);
            expect(managedMachine).toEqual(originalMachine);
            expect(completedCallbacks).toEqual([]);
            expect(settlements).toEqual([{ status: 'rejected' }]);
            // Retirement is not a daemon retry: the admitted request stays the only one, and the
            // retained attempt keeps its creation key so the next Start reconciles it idempotently.
            expect(spawnRequests).toHaveLength(1);
            const { buildManualSessionCreationKey } = await import('@/sync/ops/actions/sessionSpawnNewAction');
            expect(spawnRequests[0]?.creationKey).toBe(buildManualSessionCreationKey(attempts.at(-1)!.attemptId));
        } finally {
            spawnResult.resolve({ type: 'error', code: 'target_unavailable', retryable: false });
            await act(async () => { await send; });
            await hook.unmount();
        }
    });

    it('recovers observed install progress from the retained paid draft without submitting another Action', async () => {
        const selection = await createManagedDraft();
        const hook = await mount(await readCurrentProjection(), {
            managedMachineSelection: selection, selectedMachineId: null, selectedMachine: null,
            managedMachineAcquisition: { requestId: 'retained-send', selection: selection.selection,
                managedId: 'retained-paid', operation: { operationId: 'retained-install' } },
        });
        try {
            const { actionOperationStore } = await import('@/sync/domains/actionOperations/actionOperationStore');
            await act(async () => actionOperationStore.mergeSnapshots({ serverId: runtime.serverId, snapshots: [{
                version: 1, operationId: 'retained-install', revision: 1, actionId: 'machines.managed.acquire',
                state: 'running', scope: { accountId: 'account-a', machineId: 'controller' }, title: 'Install',
                createdAt: 1, startedAt: 1, cancellation: 'supported',
                progress: { kind: 'phase', phase: 'install', label: 'Installing Happier' },
            }] }));
            expect(hook.getCurrent().managedMachineCreationProgress).toMatchObject({
                kind: 'acquiring', managedId: 'retained-paid',
                operation: { operationId: 'retained-install', progress: { label: 'Installing Happier' } },
            });
            expect(spawnRequests).toEqual([]);
            await act(async () => actionOperationStore.mergeSnapshots({ serverId: runtime.serverId, snapshots: [{
                version: 1, operationId: 'retained-install', revision: 2, actionId: 'machines.managed.acquire',
                state: 'succeeded', scope: { accountId: 'account-a', machineId: 'controller' }, title: 'Install',
                createdAt: 1, startedAt: 1, settledAt: 2, cancellation: 'supported',
            }] }));
            // Historical success is not proof that the current managed row remains enrolled, and nothing works on it anymore.
            expect(hook.getCurrent().managedMachineCreationProgress).toEqual({ kind: 'idle' });
            await hook.rerender({ ...hook.params, draftScope: { serverId: runtime.serverId, accountId: 'replacement-account' } });
            expect(hook.getCurrent().managedMachineCreationProgress).toEqual({ kind: 'idle' });
        } finally {
            await hook.unmount();
        }
    });

    it('keeps the admitted machine continuation current when only the archive choice changes during install', async () => {
        const selection = await createManagedDraft();
        managedMachine = {
            id: 'paid', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: selection.receipt.launch, controller: selection.receipt.controller,
            allocation: 'bound', resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: { nativeId: 'same-native' } },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
        };
        const waiting = createDeferred<void>();
        managedOperationWait = waiting.promise;
        managedOperationSettled = true;
        let hook: Awaited<ReturnType<typeof mount>>;
        hook = await mount(await readCurrentProjection(), {
            managedMachineSelection: selection,
            managedMachineAcquisition: { requestId: 'same-send', selection: selection.selection, managedId: 'paid', operation: { operationId: 'bot-install' } },
            selectedMachineId: null, selectedMachine: null,
            onManagedMachineAcquisitionChange: () => {},
            onManagedMachineEnrolled: async machineId => {
                await hook.rerender({ ...hook.params, managedMachineSelection: { ...selection, archiveEffect: 'stop' },
                    selectedMachineId: machineId, selectedMachine: createMachineFixture({ id: machineId }) });
            },
        });
        let send: Promise<void> | undefined;
        try {
            await act(async () => { send = startCreation(hook, { initialMessage: 'skip' }); });
            await vi.waitFor(() => expect(hook.getCurrent().managedMachineCreationProgress.kind).toBe('acquiring'));
            const { actionOperationStore } = await import('@/sync/domains/actionOperations/actionOperationStore');
            await act(async () => {
                actionOperationStore.mergeSnapshots({ serverId: runtime.serverId, snapshots: [{
                    version: 1, operationId: 'bot-install', revision: 1, actionId: 'machines.managed.acquire',
                    state: 'running', scope: { accountId: 'account-a', machineId: 'controller' }, title: 'Install',
                    createdAt: 1, startedAt: 1, cancellation: 'supported',
                    progress: { kind: 'phase', phase: 'install', label: 'Installing Happier' },
                }] });
                actionOperationStore.setMachineObservation({ serverId: runtime.serverId, machineId: 'controller' }, 'unavailable');
            });
            expect(hook.getCurrent().managedMachineCreationProgress).toMatchObject({
                kind: 'acquiring', operationObservation: 'unavailable',
            });
            await hook.rerender({ ...hook.params, managedMachineSelection: { ...selection, archiveEffect: 'stop' } });
            waiting.resolve();
            // Session start reaches its real transport after the same native install settles.
            // A rejected start creates no archive trigger regardless of the chosen effect.
            await vi.waitFor(() => expect(spawnRequests).toHaveLength(1));
            expect(spawnRequests[0]?.executionTarget).toEqual({ serverId: runtime.serverId, machineId: 'm1' });
        } finally {
            waiting.resolve();
            spawnResult.resolve({ type: 'error', code: 'target_unavailable', retryable: false });
            await act(async () => { await send; });
            await hook.unmount();
        }
    });

    it('keeps Bot creation facts in ordinary custody across pending managed enrollment and Send refusal', async () => {
        const selection = await createManagedDraft();
        managedMachine = {
            id: 'bot-paid', homeId: runtime.serverIdentityId, custodianAccountId: 'account-a',
            launch: selection.receipt.launch, controller: selection.receipt.controller,
            allocation: 'bound', resource: { contributionRef: selection.receipt.launch.provider, schemaVersion: 1, value: { nativeId: 'same-paid-resource' } },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
        };
        const acquisition = { requestId: 'bot-managed-send', selection: selection.selection,
            managedId: managedMachine.id, operation: { operationId: 'bot-install' } };
        const scope = { serverId: runtime.serverId, accountId: 'account-a' };
        const draftId = 'bot-managed-continuation';
        const initialSessionFacts = { bot: { kind: 'bot' }, createdAsBot: true } as const;
        const promptStack = [{ id: 'session.instructions',
            ref: { kind: 'doc', serverId: runtime.serverId, artifactId: 'managed-instructions' },
            enabled: true, required: true, placement: 'system_append' }] as const;
        const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
        await prepareSessionDraftPersistenceStorage();
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { buildNewSessionAuthoringDraftFromPersistedDraft } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
            input: '', sessionName: 'Managed helper', initialSessionFacts, memoryEnabled: false, promptStack,
            managedMachineSelection: selection, managedMachineAcquisition: acquisition,
            selectedMachineId: null, selectedPath: '/tmp', targetServerId: runtime.serverId,
            selectedProfileId: null, selectedSecretId: null, agentType: agentId, agentTarget,
            permissionMode: 'default', acpSessionModeId: null, updatedAt: 1,
        } });
        const reopened = readNewSessionDraftFromRepository({ scope, draftId });
        if (!reopened) throw new Error('Expected managed Bot draft');
        const projection = await readCurrentProjection();
        const { storage } = await import('@/sync/domains/state/storageStore');
        storage.getState().applySettingsLocal({ memoryUpkeepInNewBots: false });
        let hook: Awaited<ReturnType<typeof mount>>;
        hook = await mount(projection, {
            draftId, authoringDraft: buildNewSessionAuthoringDraftFromPersistedDraft(reopened),
            managedMachineSelection: selection, managedMachineAcquisition: acquisition,
            selectedMachineId: null, selectedMachine: null,
            onManagedMachineAcquisitionChange: () => {},
            onManagedMachineEnrolled: async machineId => {
                await hook.rerender({ ...hook.params, selectedMachineId: machineId,
                    selectedMachine: createMachineFixture({ id: machineId }),
                    authoringDraft: { ...hook.params.authoringDraft!, executionTarget: {
                        kind: 'machine', target: { serverId: runtime.serverId, machineId },
                    } },
                });
            },
        });
        try {
            await act(async () => { await hook.getCurrent().handleCreateSession({ initialMessage: 'skip' }); });
            expect(spawnRequests).toEqual([]);
            expect(readNewSessionDraftFromRepository({ scope, draftId })).toMatchObject({
                sessionName: 'Managed helper', initialSessionFacts, memoryEnabled: false,
                managedMachineAcquisition: acquisition, promptStack,
            });
            managedOperationSettled = true;
            let send: Promise<void> | undefined;
            await act(async () => { send = startCreation(hook, { initialMessage: 'skip' }); });
            await vi.waitFor(() => expect(spawnRequests).toHaveLength(1));
            expect(spawnRequests[0]).toMatchObject({
                title: 'Managed helper', identity: initialSessionFacts, memoryEnabled: false, promptStack,
                executionTarget: { serverId: runtime.serverId, machineId: 'm1' },
            });
            spawnResult.resolve({ type: 'error', code: 'target_unavailable', retryable: false });
            await act(async () => { await send; });
            expect(readNewSessionDraftFromRepository({ scope, draftId })).toMatchObject({
                sessionName: 'Managed helper', initialSessionFacts, memoryEnabled: false,
                managedMachineAcquisition: acquisition, promptStack,
            });
        } finally {
            spawnResult.resolve({ type: 'error', code: 'target_unavailable', retryable: false });
            await hook.unmount();
        }
    });

    it.each([
        { type: 'error', code: 'target_unavailable', retryable: false },
        { type: 'pending', retryWithSameCreationKey: true, outcome: 'unknown' },
    ] satisfies SessionSpawnNewResultV1[])('creates authored Instructions before ordinary Send and retains the qualified reference after $type', async result => {
        const scope = { serverId: runtime.serverId, accountId: 'account-a' };
        const draftId = 'authored-instructions-ordinary-send';
        const instructionsDraft = { title: 'Build helper remit', markdown: 'Preserve the project conventions.' };
        const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
        await prepareSessionDraftPersistenceStorage();
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { buildNewSessionAuthoringDraftFromPersistedDraft } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
            input: '', sessionName: 'Build helper', initialSessionFacts: { bot: { kind: 'bot' }, createdAsBot: true },
            selectedMachineId: 'm1', selectedPath: '/tmp', targetServerId: runtime.serverId,
            selectedProfileId: null, selectedSecretId: null, agentType: agentId, agentTarget,
            permissionMode: 'default', acpSessionModeId: null, updatedAt: 1,
        } });
        const reopened = readNewSessionDraftFromRepository({ scope, draftId });
        if (!reopened) throw new Error('Expected ordinary authored Bot draft');
        const submitted = { draftId, authoringDraft: buildNewSessionAuthoringDraftFromPersistedDraft(reopened),
            getInstructionsDraft: () => instructionsDraft, getSessionName: () => 'Renamed before Send' };
        const hook = await mount(await readCurrentProjection(), submitted);
        spawnResult.resolve(result);
        try {
            await act(async () => { await hook.getCurrent().handleCreateSession({ initialMessage: 'skip' }); });
            expect(instructionsArtifacts.list()).toHaveLength(1);
            const created = instructionsArtifacts.list()[0]!;
            expect(instructionsArtifacts.readPlainBody(created.id)).toContain(instructionsDraft.markdown);
            const promptStack = [{ id: 'session.instructions',
                ref: { kind: 'doc', serverId: runtime.serverId, artifactId: created.id },
                enabled: true, required: true, placement: 'system_append' }];
            expect(spawnRequests).toHaveLength(1);
            expect(spawnRequests[0]).toMatchObject({ promptStack, title: 'Renamed before Send',
                identity: { bot: { kind: 'bot' }, createdAsBot: true } });
            expect(spawnRequests[0]).not.toHaveProperty('initialInput');
            expect(spawnRequests[0]).not.toHaveProperty('memoryEnabled');
            expect(spawnRequests[0]).not.toHaveProperty('managedCreation');
            expect(scopeRules.size).toBe(0);
            expect(readNewSessionDraftFromRepository({ scope, draftId })).toMatchObject({ promptStack, instructionsDraft: null });
            expect(instructionsArtifacts.read(created.id)).not.toBeNull();
        } finally { await hook.unmount(); }
    });

    it.each(['open', 'startAnother'] as const)('keeps the shown prompt and launch choices after Instructions refusal with afterSend=%s', async afterSend => {
        instructionsCreateUnavailable = true;
        const scope = { serverId: runtime.serverId, accountId: 'account-a' };
        const draftId = 'authored-instructions-document-failed';
        const instructionsDraft = { title: 'Build helper remit', markdown: 'Preserve the project conventions.' };
        const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
        await prepareSessionDraftPersistenceStorage();
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { buildNewSessionAuthoringDraftFromPersistedDraft } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
        writeNewSessionDraftToRepository({ scope, draftId, materializationIntent: 'seeded', draft: {
            input: 'Keep this authored prompt', sessionName: 'Build helper', initialSessionFacts: { bot: { kind: 'bot' }, createdAsBot: true }, instructionsDraft,
            selectedMachineId: 'm1', selectedPath: '/tmp', targetServerId: runtime.serverId,
            selectedProfileId: null, selectedSecretId: null, agentType: agentId, agentTarget,
            permissionMode: 'default', acpSessionModeId: null, updatedAt: 1,
        } });
        const reopened = readNewSessionDraftFromRepository({ scope, draftId });
        if (!reopened) throw new Error('Expected ordinary authored Bot draft');
        const onStartAnother = vi.fn();
        const promptStore = createNewSessionPromptStore(reopened.input);
        const hook = await mount(await readCurrentProjection(), { draftId, promptStore, onStartAnother,
            authoringDraft: buildNewSessionAuthoringDraftFromPersistedDraft(reopened), getInstructionsDraft: () => instructionsDraft });
        const { Modal } = await import('@/modal');
        const { t } = await import('@/text');
        vi.mocked(Modal.alert).mockClear();
        try {
            await act(async () => { await startCreation(hook, { afterSend }); });
            expect(spawnRequests).toEqual([]);
            expect(instructionsArtifacts.list()).toEqual([]);
            expect(onStartAnother).not.toHaveBeenCalled();
            expect(promptStore.getPrompt()).toBe('Keep this authored prompt');
            // The refusal keeps its typed cause beside the localized explanation (e5c68e969e6).
            const line = hook.getCurrent().startFailureLine;
            expect(line?.text).toContain(t('bots.create.documentFailed'));
            expect(vi.mocked(Modal.alert)).not.toHaveBeenCalled();
            line?.secondaryAction?.onPress();
            expect(vi.mocked(Modal.alert)).toHaveBeenCalledExactlyOnceWith(t('approvals.technicalDetails'), expect.stringContaining('action_failed'));
            expect(readNewSessionDraftFromRepository({ scope, draftId })).toMatchObject({
                input: 'Keep this authored prompt', sessionName: 'Build helper', instructionsDraft,
                selectedMachineId: 'm1', selectedPath: '/tmp', agentType: reopened.agentType, agentTarget, permissionMode: 'default',
            });
        } finally { await hook.unmount(); }
    });

    it('keeps a selected unsupported archive effect explicit before buying or starting', async () => {
        const supported = await createManagedDraft('stop');
        const selection = { ...supported, receipt: { ...supported.receipt,
            retentionCapabilities: { supportedIntents: ['start' as const, 'delete' as const] } } };
        const hook = await mount(null, { managedMachineSelection: selection, selectedMachineId: null, selectedMachine: null });
        await act(async () => { await Promise.resolve(hook.getCurrent().handleCreateSession()); });
        expect(spawnRequests).toEqual([]);
        expect(hook.getCurrent().managedMachineCreationProgress).toMatchObject({ kind: 'failed', code: 'native_intent_unsupported' });
        // Cancel keeps the chosen Preset, so the card of a start that made nothing goes by itself.
        await act(async () => { hook.getCurrent().cancelManagedMachineCreation(); });
        expect(hook.getCurrent().managedMachineCreationProgress).toEqual({ kind: 'idle' });
        await hook.unmount();
    });
    it('uses a fresh request after explicit replacement, including archive Stop on a suspend-only provider', async () => {
        const draft = await createManagedDraft('stop');
        const managedDraft = { ...draft, receipt: { ...draft.receipt,
            retentionCapabilities: { supportedIntents: ['start' as const, 'suspend' as const, 'delete' as const] } } };
        const references: Array<NonNullable<Parameters<typeof useCreateNewSession>[0]['managedMachineAcquisition']>> = [];
        const hook = await mount(null, {
            managedMachineSelection: managedDraft,
            managedMachineAcquisition: { requestId: 'previous-send', selection: managedDraft.selection, managedId: 'previous-paid' },
            selectedMachineId: null, selectedMachine: null,
            onManagedMachineAcquisitionChange: value => { if (value) references.push(value); },
            onManagedMachineEnrolled: async () => {},
        });
        await hook.rerender({ ...hook.params, launchIntentSignature: 'explicit-fresh-use', managedMachineAcquisition: null, launchUserAttemptId: null });
        await act(async () => { await Promise.resolve(hook.getCurrent().handleCreateSession()); });
        expect(references).toHaveLength(1);
        expect(references[0]?.requestId).not.toBe('previous-send');
        expect(references[0]?.managedId).toBeUndefined();
        expect(spawnRequests).toEqual([]);
        await hook.unmount();
    });
    it('emits the exact qualified Agent identity of the current projection on the spawn payload', async () => {
        const hook = await mount(await readCurrentProjection());
        let pending: void | Promise<void> = undefined;
        try {
            await act(async () => { pending = hook.getCurrent().handleCreateSession(); });
            await vi.waitFor(() => expect(spawnRequests).toHaveLength(1));
            expect(spawnRequests[0]?.agentTarget).toEqual(agentTarget);
            expect(spawnRequests[0]?.agentTarget.identity).toEqual(identity);
        } finally {
            spawnResult.resolve({ type: 'error', code: 'machine_offline', retryable: true });
            await act(async () => { await pending; });
            await hook.unmount();
        }
    });

    it.each([
        { sessionName: undefined, title: 'Bug hunt' },
        { sessionName: 'Chosen name', title: 'Chosen name' },
    ])('names the Session from a TITLE read before its prompt was wrapped unless the person named it ($sessionName)', async ({ sessionName, title }) => {
        const hook = await mount(await readCurrentProjection(), sessionName ? { getSessionName: () => sessionName } : {});
        let pending: void | Promise<void> = undefined;
        try {
            await act(async () => { pending = hook.getCurrent().handleCreateSession({ initialMessage: 'skip', initialTitle: 'Bug hunt' }); });
            await vi.waitFor(() => expect(spawnRequests).toHaveLength(1));
            expect(spawnRequests[0]?.title).toBe(title);
        } finally {
            spawnResult.resolve({ type: 'error', code: 'machine_offline', retryable: true });
            await act(async () => { await pending; });
            await hook.unmount();
        }
    });

    it('fails closed without emitting a spawn payload when the current projection cannot qualify the target', async () => {
        const hook = await mount(null);
        await act(async () => { await Promise.resolve(hook.getCurrent().handleCreateSession()); });
        expect(spawnRequests).toEqual([]);
        expect(hook.getCurrent()).toBeTruthy();
    });
});
