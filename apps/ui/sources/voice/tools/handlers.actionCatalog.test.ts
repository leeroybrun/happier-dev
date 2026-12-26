import { existsSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerDiscussionThreadForTests, createAccountTokenForTests, createHomeGovernanceHarness, installHomeGovernanceBoundaries, waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { ApprovalRequestSchema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { captureDocPassageV1 } from '@happier-dev/protocol/artifacts/artifactPassageV1';
import { describeApprovalActionFields } from '@happier-dev/protocol/actions/actionApprovalPresentation';
import { resolveInvocationAuthority } from '@happier-dev/protocol/actions/invocationAuthority';
import { DocReadResultV1Schema } from '@happier-dev/protocol/artifacts/artifactCollaborationActionsV1';
import { ArtifactActionOutputSchemasV1 } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import { AccountNoticeArtifactBodyV1Schema, AccountNoticeArtifactHeaderV1Schema } from '@happier-dev/protocol/activity/usageNoticeArtifactV1';
import { encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { SessionTargetPreviewV1Schema } from '@happier-dev/protocol/actions/sessionTargetV1';
import { WorkflowActionOutputSchemasV1 } from '@happier-dev/protocol/workflows/actionsV1';
import {
  WorkflowDefinitionV1Schema,
  WorkflowProgressEnvelopeV1Schema,
  WorkflowRunInvocationIndexV1Schema,
  sealWorkflowAcceptedSnapshotStoredEnvelopeV1,
  sealWorkflowProgressStoredEnvelopeV1,
  serializeWorkflowStoredContentEnvelopeV1,
} from '@happier-dev/protocol/workflows';
import { tryWriteServerEnabledBitInPlace } from '@happier-dev/protocol/features/serverEnabledBit';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { createWorkflowRunSummaryFixture } from '@/dev/testkit/fixtures/workflowRunFixtures';
import { buildReviewCommentFixture, storePlainReviewCommentFixture } from '@/dev/testkit/fixtures/reviewComments';
import { listActionSpecs, listVoiceToolActionSpecs } from '@happier-dev/protocol/actions/actionSpecs';
import { isSessionSectionActionIdV1 } from '@happier-dev/protocol/actions/sessionFolders';
import { SESSION_ORGANIZATION_SNAPSHOT_VERSION } from '@happier-dev/protocol/sessions/organization/constants';
import { PROJECT_DEFINITION_ACTION_SPECS } from '@happier-dev/protocol/actions/projectDefinitionActionFamily';
import { MACHINE_ADMIN_ACCESS_ACTION_SPECS } from '@happier-dev/protocol/actions/specs/machine/adminAccess';
import { PROJECT_READINESS_ACTION_SPECS_V1 } from '@happier-dev/protocol/actions/specs/projectReadiness';
import { PROJECT_CONTEXT_ACTION_SPECS } from '@happier-dev/protocol/actions/specs/projects';
import { createVoiceMachineError } from '@/voice/runtime/machine/voiceMachineError';
import { t } from '@/text';

import {
  AccountSettingsV2UpdateRequestSchema} from '@happier-dev/protocol/account/settings/accountSettingsApiV2';
import {
  formatQualifiedPluginActionId} from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import {
  getActionSpec} from '@happier-dev/protocol/actions/actionSpecs';
import {
  type ActionDefinitionV1} from '@happier-dev/protocol/actions/actionDefinitionV1';
import {
  type AccountSettingsStoredContentEnvelope} from '@happier-dev/protocol/account/settings/accountSettingsStoredContentEnvelope';
import {
  parseVoiceToolResultsFollowUp,
} from '@happier-dev/protocol/voice/toolResultsChannel';
import { buildToolResultsFollowUpPrompt } from '@/voice/context/buildVoiceToolResultsFollowUp';
import { SettingsDeclarationActionOutputSchemasV1 } from '@happier-dev/protocol/actions/settingsDeclarationActionFamily';
import { isActionDiscoverableOnToolSurface } from '@happier-dev/protocol/actions/actionToolExposure';
import { settingsDefaults } from '@/sync/domains/settings/settings';
import { createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createPlainSessionByIdResponseFixture, createSessionAccessFixture, createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { NotificationChannelCatalogRecordV1Schema, NotificationChannelCatalogMutationV1Schema,
  NOTIFICATION_CHANNELS_ROUTE_V1 } from '@happier-dev/protocol/account/settings/notificationChannelRecordV1';

const home = createHomeGovernanceHarness();
function answerHomeFeatures(serverId: string, features: ReturnType<typeof createRootLayoutFeaturesResponse>) {
  home.answer(serverId, '/v1/features', { body: features });
  home.answer(serverId, '/v1/features/authenticated', { body: features });
}
installHomeGovernanceBoundaries(home);
await loadSyncSingletonForTests();
const { createVoiceToolHandlers, resolveVoiceToolEffectClass } = await import('./handlers');
const { resolveVoiceActionExecution, decodeVoiceToolInput } = await import('./voiceActionExecution');
const { createArtifactActionsClient } = await import('@/components/artifacts/artifactActionsClient');
const { createDefaultActionExecutor, executeDefaultActionInCapturedAccount } = await import('@/sync/ops/actions/defaultActionExecutor');

describe('Voice Action reference catalog', () => {
  beforeEach(async () => { await home.reset(); });
  afterEach(async () => { await home.reset(); });
  it.runIf(existsSync(new URL('../../../../../packages/voice-visual', import.meta.url)))(
    'keeps the Computer target across replies and handler instances for one person turn', async () => {
    const accountId = 'alice';
    const serverId = await home.addHome({ name: 'Computer', serverUrl: 'https://voice-computer.test', accountId, currentAccount: true });
    const { beginVoiceSessionRuntimePreparation, resetVoiceSessionStoreForTests } = await import('../session/voiceSessionStore');
    const { createVoiceSpokenDecisionLedger } = await import('@/sync/ops/actions/voiceActionApprovalAuthority');
    const { admitVoiceVisualTurn, finishVoiceVisualTurn } = await import('./handlers');
    const { storage } = await import('@/sync/domains/state/storage');
    const scope = { serverId, accountId };
    const previousProfileScope = storage.getState().profileScope;
    storage.setState({ profileScope: scope });
    const snapshot = { adapterId: 'local_conversation', sessionId: 'computer-turn', status: 'connecting', mode: 'idle', canStop: true } as const;
    const preparation = beginVoiceSessionRuntimePreparation(snapshot, { accountScope: scope, conversationScope: null });
    try {
      const feature = await preparation.visualFeature;
      if (!feature?.available) throw new Error('Expected the installed visual feature');
      const visual = feature;
      preparation.adopt({ ...snapshot, status: 'connected' });
      const signal = new AbortController().signal;
      async function share(sourceId: string) {
        const target = { kind: 'display', displayId: sourceId } as const;
        const binding = await visual.reviewComputerShare({ source: { machineId: 'machine', target, provider: 'cua' },
          processingDestination: 'Voice', access: 'see',
        }, { sourceId, signal, accountLifetime: { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) } }).share();
        if (!('marks' in binding)) throw new Error('Expected Computer share');
        visual.presentComputerCapture(binding, { ok: true, result: { status: 'captured', sourceId, target, provider: 'cua', captureId: sourceId,
          geometry: { captureWidth: 1, captureHeight: 1, nativeWidth: 1, nativeHeight: 1, scaleX: 1, scaleY: 1, originX: 0, originY: 0,
            crop: { x: 0, y: 0, width: 1, height: 1 } }, frame: { mimeType: 'image/png', base64: 'CQ==' },
        } });
        const picture = binding.marks.read()?.picture;
        if (!picture) throw new Error('Expected a picture');
        binding.marks.update(picture, 'person', [{ id: 'mark', kind: 'ellipse', color: 'red', size: 's', rect: { x: 0, y: 0, width: 1, height: 1 } }]);
      }
      const ledger = createVoiceSpokenDecisionLedger();
      const handlers = () => createVoiceToolHandlers({ resolveSessionId: () => null, currentServerId: serverId, decisionLedger: ledger });
      const firstHandler = handlers();
      const call = async (handler: ReturnType<typeof handlers>, personTurnSeq?: number, browserTurn?: object) =>
        JSON.parse(await handler.action_execute!({ actionId: 'computer.capture', input: {} },
          { serverId, personTurnSeq, browserTurn, turnOrigin: 'person' }));
      await share('first');
      const first = ledger.beginPersonTurn();
      await admitVoiceVisualTurn(ledger, first, scope);
      const attachImage = vi.fn();
      const firstCapture = JSON.parse(await firstHandler.action_execute!({ actionId: 'computer.capture', input: {} },
        { serverId, personTurnSeq: first, browserTurn: {}, turnOrigin: 'person', attachImage }));
      expect(firstCapture, JSON.stringify(firstCapture)).toMatchObject({ ok: true, result: { captureId: 'first' } });
      expect(attachImage).toHaveBeenCalledWith(expect.objectContaining({ kind: 'image', bytes: new Uint8Array([9]) }),
        expect.any(AbortSignal), expect.any(Function));
      await share('second');
      expect(await call(firstHandler, first, {})).toMatchObject({ ok: false, errorCode: 'tool_cancelled' });
      expect(await call(handlers(), first)).toMatchObject({ ok: false, errorCode: 'tool_cancelled' });
      expect(await call(handlers())).toMatchObject({ ok: false, errorCode: 'target_unavailable' });
      const next = ledger.beginPersonTurn();
      await admitVoiceVisualTurn(ledger, next, scope);
      expect(await call(handlers(), next)).toMatchObject({ ok: true, result: { captureId: 'second' } });
      finishVoiceVisualTurn(ledger, next);
      await vi.waitFor(() => expect(visual.readComputerShare()?.marks.read()).toBeNull());
    } finally {
      preparation.dispose();
      resetVoiceSessionStoreForTests();
      storage.setState({ profileScope: previousProfileScope });
    }
  });
  it.runIf(existsSync(new URL('../../../../../packages/voice-visual', import.meta.url)))(
    'attaches one fresh picture after sent Computer input and preserves input and capture refusals', async () => {
    const accountId = 'alice';
    const serverId = await home.addHome({ name: 'Computer', serverUrl: 'https://voice-computer-input.test',
      serverIdentityId: 'srv_voice_computer_input', accountId, currentAccount: true });
    const { answerExternalActionAccountForHome } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    const { beginVoiceSessionRuntimePreparation, resetVoiceSessionStoreForTests } = await import('../session/voiceSessionStore');
    const { createVoiceSpokenDecisionLedger } = await import('@/sync/ops/actions/voiceActionApprovalAuthority');
    const { admitVoiceVisualTurn } = await import('./handlers');
    const { storage } = await import('@/sync/domains/state/storage');
    const scope = { serverId, accountId };
    const previousProfileScope = storage.getState().profileScope;
    storage.setState({ profileScope: scope });
    const snapshot = { adapterId: 'local_conversation', sessionId: 'computer-input', status: 'connecting', mode: 'idle', canStop: true } as const;
    const preparation = beginVoiceSessionRuntimePreparation(snapshot, { accountScope: scope, conversationScope: null });
    try {
      const feature = await preparation.visualFeature;
      if (!feature?.available) throw new Error('Expected the installed visual feature');
      preparation.adopt({ ...snapshot, status: 'connected' });
      const target = { kind: 'display', displayId: 'primary' } as const;
      const identity = { sourceId: 'shared-display', target, provider: 'cua' } as const;
      const machine = { machineId: 'machine', installationId: 'installation', tokenEpoch: 0, requesterInvocation: 'optional' } as const;
      const geometry = { captureWidth: 1, captureHeight: 1, nativeWidth: 1, nativeHeight: 1, scaleX: 1, scaleY: 1,
        originX: 0, originY: 0, crop: { x: 0, y: 0, width: 1, height: 1 } };
      const frame = (captureId: string, base64: string) => ({
        ...identity, status: 'captured', captureId, geometry, frame: { mimeType: 'image/png', base64 },
      });
      let inputDenied = false;
      let pictureDenied = false;
      const input = vi.fn((_operands: unknown) => inputDenied
        ? { ...identity, status: 'failed', code: 'stale_capture' } : { ...identity, status: 'dispatched' });
      const capture = vi.fn((_operands: unknown) => pictureDenied
        ? { ...identity, status: 'failed', code: 'capture_failed' } : frame('fresh', 'Cg=='));
      await answerExternalActionAccountForHome(home, serverId, { ...machine, actionId: 'computer.target.get',
        execute: () => ({ provider: identity.provider, sourceId: identity.sourceId, selectedTarget: target, consentGranted: true,
          approvalDisplay: { machineDisplayName: 'Machine', requiresTargetSelection: false } }) });
      await answerExternalActionAccountForHome(home, serverId, { ...machine, actionId: 'computer.input', execute: input });
      await answerExternalActionAccountForHome(home, serverId, { ...machine, actionId: 'computer.capture', execute: capture });
      await home.setActionPolicy(serverId, ['computer.input', 'computer.capture'], 'voice', 'allowed');
      const signal = new AbortController().signal;
      const share = await feature.reviewComputerShare({ source: { machineId: machine.machineId, target, provider: 'cua' },
        processingDestination: 'Voice', access: 'use',
      }, { sourceId: identity.sourceId, signal, accountLifetime: { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) } }).share();
      if (!('marks' in share)) throw new Error('Expected Computer share');
      feature.presentComputerCapture(share, { ok: true, result: frame('original', 'CQ==') });
      const ledger = createVoiceSpokenDecisionLedger();
      const personTurnSeq = ledger.beginPersonTurn();
      await admitVoiceVisualTurn(ledger, personTurnSeq, scope);
      const { action_execute: execute } = createVoiceToolHandlers({ resolveSessionId: () => null, currentServerId: serverId, decisionLedger: ledger });
      const attachImage = vi.fn();
      const call = async (callId: string, captureId: string) => JSON.parse(await execute!({
        actionId: 'computer.input', input: { captureId, operation: { kind: 'click', x: 0, y: 0 } },
      }, { serverId, callId, personTurnSeq, turnOrigin: 'person', attachImage }));

      const sent = await call('first', 'original');
      expect(sent, JSON.stringify(sent)).toMatchObject({ ok: true, result: { status: 'dispatched',
        check: expect.stringMatching(/only in the attached picture/i), observation: { captureId: 'fresh', geometry } } });
      expect(capture).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(identity), expect.anything());
      expect(attachImage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ bytes: Uint8Array.of(10) }),
        expect.any(AbortSignal), expect.any(Function));
      // The input is exactly what the start notice shows the model: Voice knows no Account scope.
      const draw = async (callId: string, captureRef: string, extra = {}) => JSON.parse(await execute!({
        actionId: 'media.annotation.apply', input: { target: { kind: 'capture', captureRef }, operations: [{ kind: 'mark.add', mark: {
          id: '1', kind: 'arrow', from: { x: 0, y: 0 }, to: { x: 1000, y: 1000 }, color: 'blue', size: 'm' } }], ...extra },
      }, { serverId, callId, personTurnSeq, turnOrigin: 'person', attachImage }));
      const drawn = await draw('draw', 'fresh');
      expect(drawn, JSON.stringify(drawn)).toMatchObject({ ok: true });
      expect(share.marks.read()?.voice.marks).toEqual([expect.objectContaining({ kind: 'arrow', to: { x: 1, y: 1 } })]);
      expect(await draw('draw-elsewhere', 'gone')).toMatchObject({ ok: false,
        details: { explanation: expect.stringMatching(/^I didn't draw anything/) } });
      expect(await draw('draw-into', 'fresh', { into: { sessionId: 'other' } })).toMatchObject({ ok: false, errorCode: 'invalid_parameters',
        details: { explanation: expect.stringMatching(/^I didn't draw anything/) } });
      expect(share.marks.read()?.voice.marks).toHaveLength(1);
      pictureDenied = true;
      expect(await call('second', 'fresh')).toMatchObject({ ok: true, result: { status: 'dispatched', imageStatus: 'unavailable',
        check: expect.stringMatching(/could not see/i) } });
      expect(input.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ ...identity, captureId: 'fresh' }));
      inputDenied = true;
      expect(await call('third', 'fresh')).toMatchObject({ ok: false, errorCode: 'stale_capture',
        details: { explanation: expect.stringMatching(/^I haven't pressed or typed anything yet/) } });
      expect(feature.readComputerControlResult(share)).toMatchObject({ ok: true, value: { status: 'failed', code: 'stale_capture' } });
      expect(capture).toHaveBeenCalledTimes(2);
      expect(attachImage).toHaveBeenCalledTimes(1);
      // Shared to look at only: Voice gets the way out, because there is no request to tap.
      const inputs = input.mock.calls.length;
      const seen = await feature.reviewComputerShare({ source: { machineId: machine.machineId, target, provider: 'cua' },
        processingDestination: 'Voice', access: 'see',
      }, { sourceId: identity.sourceId, signal, accountLifetime: { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) } }).share();
      if (!('marks' in seen)) throw new Error('Expected Computer share');
      const lookTurn = ledger.beginPersonTurn();
      await admitVoiceVisualTurn(ledger, lookTurn, scope);
      expect(JSON.parse(await execute!({ actionId: 'computer.input', input: { captureId: 'fresh', operation: { kind: 'click', x: 0, y: 0 } } },
        { serverId, callId: 'fourth', personTurnSeq: lookTurn, turnOrigin: 'person', attachImage }))).toMatchObject({
        ok: false, errorCode: 'access_denied', details: { explanation: expect.stringMatching(/^I didn't press or type anything.*share it with Voice again/) },
      });
      expect(input).toHaveBeenCalledTimes(inputs);
    } finally {
      preparation.dispose();
      resetVoiceSessionStoreForTests();
      storage.setState({ profileScope: previousProfileScope });
    }
  });
  it('uses the Folder tools on the selected Home and honors its Voice Action policy', async () => {
    const serverId = await home.addHome({ name: 'Folders Home', serverUrl: 'https://voice-folders.test',
      accountId: 'alice', currentAccount: true });
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null });
    const folderTools = listVoiceToolActionSpecs().filter(spec => isSessionSectionActionIdV1(spec.id));
    const folderIds = listActionSpecs().map(spec => spec.id).filter(isSessionSectionActionIdV1);
    expect(folderTools.map(spec => spec.id)).toEqual(expect.arrayContaining(folderIds));
    for (const spec of folderTools) {
      expect(handlers[spec.bindings!.voiceClientToolName!], spec.id).toBeTypeOf('function');
    }

    const folder = (folderId: string, name: string, parentFolderId: string | null) => ({
      folderId, folderKey: folderId, parentFolderId, parentFolderKey: parentFolderId,
      sortKey: null, display: { t: 'plain', v: { name, icon: null } },
      archivedAt: null, createdAt: 1, updatedAt: 1,
    });
    home.answer(serverId, 'GET /v2/session-organization', { body: { snapshot: {
      schemaVersion: SESSION_ORGANIZATION_SNAPSHOT_VERSION, version: 1,
      folders: [folder('release', 'Release', null), folder('hotfixes', 'Hotfixes', 'release')],
      pins: [], folderAssignments: [], tags: [], tagAssignments: [], orderEntries: [], labels: [],
    } } });
    const readFolders = () => handlers.session_folders_list!({}, { serverId });
    const listed = JSON.parse(await readFolders());
    expect(listed, JSON.stringify(listed)).toMatchObject({ ok: true, folders: expect.arrayContaining([
      expect.objectContaining({ folderId: 'hotfixes', parentId: 'release' }),
    ]) });
    await home.setActionPolicy(serverId, 'session.folders.list', 'voice', 'off');
    expect(JSON.parse(await readFolders())).toMatchObject({ ok: false, errorCode: 'action_disabled' });
  });
  it.each(['session.folders.delete', 'session.folders.archive'] as const)(
    'reads %s back on a spoken turn and changes nothing when the person cancels', async actionId => {
      const serverId = await home.addHome({ name: 'Folder readback', serverUrl: 'https://folder-readback.test',
        accountId: 'alice', currentAccount: true });
      const features = createRootLayoutFeaturesResponse();
      tryWriteServerEnabledBitInPlace(features, 'voice', true);
      answerHomeFeatures(serverId, features);
      home.answer(serverId, 'GET /v2/account/settings', { body: { version: 1, content: {
        t: 'plain', v: { voice: { ...settingsDefaults.voice, canApproveRequests: true } },
      } } });
      home.answer(serverId, 'GET /v2/session-organization', { body: { snapshot: {
        schemaVersion: SESSION_ORGANIZATION_SNAPSHOT_VERSION, version: 1,
        folders: [{ folderId: 'release', folderKey: 'release', parentFolderId: null, parentFolderKey: null, sortKey: null,
          display: { t: 'plain', v: { name: 'Release', icon: null } }, archivedAt: null, createdAt: 1, updatedAt: 1 }],
        pins: [], folderAssignments: [], tags: [], tagAssignments: [], orderEntries: [], labels: [],
      } } });
      const { setVoiceSessionSnapshot, resetVoiceSessionStoreForTests } = await import('@/voice/session/voiceSessionStore');
      setVoiceSessionSnapshot({ adapterId: 'local_conversation', sessionId: 'folder-call', status: 'connected', mode: 'listening', canStop: true });
      const readBacks: string[] = [];
      const handlers = createVoiceToolHandlers({ resolveSessionId: () => null, currentServerId: serverId,
        playHostText: async ({ text }) => { readBacks.push(text); return { status: 'cancelled' as const }; } });
      try {
        const toolName = getActionSpec(actionId).bindings!.voiceClientToolName!;
        const outcome = JSON.parse(await handlers[toolName]!({ folderId: 'release' },
          { serverId, effectId: `folder-${actionId}`, turnOrigin: 'person' }));
        expect(readBacks, JSON.stringify(outcome)).toHaveLength(1);
        expect(outcome).toMatchObject({ ok: false, errorCode: 'approval_canceled' });
        expect(home.requests.filter(request => request.method !== 'GET')).toEqual([]);
      } finally { resetVoiceSessionStoreForTests(); }
    });
  it('returns canonical generic results without decoding them again and retains current policy', async () => {
    const serverId = await home.addHome({ name: 'Voice result processing', serverUrl: 'https://voice-result-processing.test',
      accountId: 'alice', currentAccount: true });
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => 'current-session' });
    const input = { actionId: 'session.message.send', target: { selector: 'self' } };
    const dispatch = () => handlers.action_execute!({ actionId: 'session.targets.resolve', input }, { serverId });
    const parse = vi.spyOn(JSON, 'parse');
    let raw: string;
    let resultDecodeCount: number;
    try {
      raw = await dispatch();
      resultDecodeCount = parse.mock.calls.filter(([value]) => value === raw).length;
    } finally {
      parse.mockRestore();
    }
    expect(resultDecodeCount).toBe(0);
    expect(JSON.parse(raw)).toMatchObject({ ok: true, result: { coverage: 'complete',
      addresses: [{ serverId, sessionId: 'current-session' }], error: null } });
    await home.setActionPolicy(serverId, 'session.targets.resolve', 'voice', 'off');
    expect(JSON.parse(await dispatch())).toMatchObject({ ok: false, errorCode: 'action_disabled' });
  });
  it('withholds Current UI tools when the answering client has no context port', async () => {
    const { storage } = await import('@/sync/domains/state/storage');
    const { isCurrentUiContextActionId } = await import('@happier-dev/protocol/actions/actionIds');
    const { listVoiceToolActionSpecs } = await import('@happier-dev/protocol/actions/actionSpecs');
    const { createBundledConversationRuntimeHostLease } = await import('@/voice/registry/bundledConversationRuntimeHost');
    const previousSettings = storage.getState().settings;
    storage.setState({ settings: {
      ...previousSettings,
      experiments: true,
      featureToggles: { ...previousSettings.featureToggles, voice: true },
      voice: { ...previousSettings.voice, privacy: { ...previousSettings.voice.privacy, currentUiContextMode: 'on_demand' } },
    } });
    const lease = createBundledConversationRuntimeHostLease();
    try {
      const currentUiNames = listVoiceToolActionSpecs().filter(spec => isCurrentUiContextActionId(spec.id))
        .map(spec => spec.bindings?.voiceClientToolName);
      const handlers = createVoiceToolHandlers({ resolveSessionId: () => null });
      expect(Object.keys(handlers).filter(name => currentUiNames.includes(name))).toEqual([]);
      expect(lease.host.getRealtimeClientToolDefinitions({ exposure: 'current_ui_only' })).toEqual([]);
      const assistantNames = lease.host.getRealtimeClientToolDefinitions({ exposure: 'voice_assistant' }).map(tool => tool.name);
      expect(assistantNames).toContain('searchActionSpecs');
      expect(assistantNames.filter(name => currentUiNames.includes(name))).toEqual([]);
    } finally {
      lease.revoke();
      storage.setState({ settings: previousSettings });
    }
  });

  it('discovers and reads the mounted File view by Action ID without a named tool', async () => {
    const serverId = await home.addHome({ name: 'Voice File view', serverUrl: 'https://voice-file-view.test',
      accountId: 'alice', currentAccount: true });
    const features = createRootLayoutFeaturesResponse();
    tryWriteServerEnabledBitInPlace(features, 'voice', true);
    answerHomeFeatures(serverId, features);
    home.answer(serverId, 'GET /v2/account/settings', { body: { version: 1, content: {
      t: 'plain', v: { voice: { ...settingsDefaults.voice, audibleWaitingCue: true } },
    } } });
    const { registerFileViewActionOwner } = await import('@/sync/ops/actions/scopeActionFamily');
    const unregister = registerFileViewActionOwner('voice-file-view', () => ({
      tabId: 'file:src/main.ts', active: true, serverId, accountId: 'alice', mode: 'changes', blame: true,
      changesScope: { kind: 'workingTree' }, availableModes: ['view', 'changes'],
      blameAvailable: true, changesScopeAvailable: true, set: () => false,
    }));
    const unregisterRetained = registerFileViewActionOwner('retained-file-view', () => ({
      tabId: 'file:src/retained.ts', active: false, serverId, accountId: 'alice', mode: 'view', blame: false,
      availableModes: ['view'], blameAvailable: false, changesScopeAvailable: false, set: () => false,
    }));
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null, currentServerId: serverId });
    const invoke = async (actionId: string, input: unknown) => JSON.parse(await handlers.action_execute!(
      { actionId, input }, { serverId, turnOrigin: 'person' },
    ));
    try {
      expect(await invoke('action.spec.get', { id: 'file.view.get' })).toMatchObject({ ok: true });
      const result = await invoke('file.view.get', {});
      expect(result).toMatchObject({ ok: true, result: {
        tabId: 'file:src/main.ts', mode: 'changes', blame: true,
      } });
      expect(await invoke('action.spec.get', { id: 'scm.remote.setUrl' })).toMatchObject({ ok: false });
      expect(await invoke('action.options.resolve', { actionId: 'scm.remote.setUrl', fieldPath: 'name' }))
        .toMatchObject({ ok: false, errorCode: 'action_disabled' });
      expect(await invoke('action.options.resolve', { actionId: 'file.view.get', fieldPath: 'tabId' }))
        .toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
      const { projectVoiceToolResultsForFollowUp } = await import('@/voice/context/buildVoiceToolResultsFollowUp');
      const [delivery] = projectVoiceToolResultsForFollowUp([{
        t: 'action_execute', args: { actionId: 'file.view.get', input: { tabId: 'file:src/main.ts' } }, result,
      }], { shareFilePaths: false, sharePermissionRequests: false, shareSessionSummary: false });
      expect(delivery).toEqual({ t: 'action_execute', args: null,
        result: { ok: true, result: { mode: 'changes', blame: true, changesScope: { kind: 'workingTree' } } } });
      expect(await invoke('file.view.get', { tabId: 'file:src/retained.ts' }))
        .toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
      const { invokeScopeAction } = await import('@/sync/ops/actions/scopeActionFamily');
      expect(await invokeScopeAction('file.view.get', { tabId: 'file:src/retained.ts' },
        { surface: 'ui', serverId, runtimeAccountId: 'alice' }))
        .toMatchObject({ tabId: 'file:src/retained.ts', mode: 'view', blame: false });
      expect(await invoke('file.view.get', { tabId: 7 })).toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
      const { createBundledConversationRuntimeHostLease } = await import('@/voice/registry/bundledConversationRuntimeHost');
      const { voiceSessionBindingStore } = await import('@/voice/binding/voiceConversationBindingStore');
      const controlSessionId = 'file-view-sdk-control';
      const adapterId = 'file-view-sdk';
      const conversationSessionId = 'file-view-voice-carrier';
      voiceSessionBindingStore.getState().bind({ adapterId, controlSessionId, conversationSessionId,
        conversationSessionAddress: { serverId, sessionId: conversationSessionId }, targetSessionAddress: null,
        transcriptMode: 'native_session', updatedAt: 1 });
      const lease = createBundledConversationRuntimeHostLease();
      try {
        const tool = lease.host.getRealtimeClientToolDefinitions({ exposure: 'voice_assistant', controlSessionId, adapterId })
          .find(definition => definition.name === 'action_execute')!;
        expect(await tool.execute({ actionId: 'file.view.get', input: {} })).toMatchObject({
          ok: true, result: { mode: 'changes', blame: true },
        });
        const anchor = 'voiceConversations.waitingSound';
        expect(await invoke('action.spec.get', { id: 'settings.set' })).toMatchObject({ ok: true });
        const before = await invoke('settings.get', { anchor });
        expect(before, JSON.stringify(before)).toMatchObject({ ok: true, result: { value: true } });
        const beforeWrites = home.requestsFor('/v2/account/settings').filter(request => request.method !== 'GET').length;
        await expect(tool.execute({ actionId: 'settings.set', input: { anchor, value: !before.result.value } }))
          .rejects.toThrow('voice_effect_call_custody_required');
        expect(await invoke('settings.get', { anchor })).toEqual(before);
        expect(home.requestsFor('/v2/account/settings').filter(request => request.method !== 'GET')).toHaveLength(beforeWrites);
      } finally {
        lease.revoke();
        voiceSessionBindingStore.getState().unbind(conversationSessionId);
      }
    } finally { unregisterRetained(); unregister(); }
  });

  it('lets Voice find Memory Save and hear the bound Session’s typed refusal with Memory off', async () => {
    const serverId = await home.addHome({ name: 'Voice Memory policy', serverUrl: 'https://voice-memory-policy.test',
      accountId: 'alice', currentAccount: true });
    const session = createSessionFixture({ id: 'voice-memory-target', serverId });
    const { storage } = await import('@/sync/domains/state/storage');
    const setMemory = (memoryEnabled: boolean) => {
      const current = createSessionFixture(session, { memoryEnabled });
      storage.getState().applySessions([current]);
      home.answer(serverId, `GET /v2/sessions/${session.id}`, { body: createPlainSessionByIdResponseFixture(current) });
    };
    setMemory(false);
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => session.id, currentServerId: serverId,
      resolveCurrentSessionAddress: async () => ({ serverId, sessionId: session.id }) });
    const discover = (id: string) => handlers.action_execute!({ actionId: 'action.spec.get', input: { id } })
      .then(raw => JSON.parse(raw));
    const search = async () => JSON.parse(await handlers.action_execute!({
      actionId: 'action.spec.search', input: { query: 'memory.remember' },
    }));
    const save = handlers.action_execute!({ actionId: 'memory.remember',
      input: { scope: 'account', text: 'Keep the silver compass.' } },
    { serverId, effectId: 'voice-save-with-memory-off', turnOrigin: 'person' }).then(raw => JSON.parse(raw));
    const writeDiscovery = await discover('memory.remember');
    const refusal = await save;
    expect(refusal).toMatchObject({ ok: false, errorCode: 'action_disabled', details: { reason: 'session_memory_off' } });
    const { redactVoiceActionExecutionResultForProvider } = await import('@/voice/context/redactVoiceToolResult');
    const projected = redactVoiceActionExecutionResultForProvider('memoryRemember', refusal, {
      shareFilePaths: false, sharePermissionRequests: false, shareSessionSummary: false,
    });
    expect(projected).toMatchObject({ ok: false, errorCode: 'action_disabled',
      error: expect.stringMatching(/memory is off for this session.*turn it on/i),
      details: { reason: 'session_memory_off' } });
    const { resolveSpokenActionOutcome } = await import('@/voice/context/spokenActionOutcome');
    expect(resolveSpokenActionOutcome({ t: 'action_execute', args: { actionId: 'memory.remember' }, result: projected }))
      .toBe(t('voiceSurface.sessionMemoryOff'));
    expect(writeDiscovery).toMatchObject({ ok: false, errorCode: 'action_disabled', details: { reason: 'session_memory_off' } });
    expect(await discover('memory.read')).toMatchObject({ ok: true });
    expect(home.artifacts(serverId).list()).toEqual([]);
    setMemory(true);
    expect(await discover('memory.remember')).toMatchObject({ ok: true });
    const available = await search();
    expect(available.result.actionSpecs).toContainEqual(expect.objectContaining({ id: 'memory.remember' }));
    setMemory(false);
    expect((await search()).result.actionSpecs).toContainEqual(expect.objectContaining({ id: 'memory.remember' }));
  });

  it('reads the bound child’s real failed turn through the canonical Voice status tool', async () => {
    const serverId = await home.addHome({ name: 'Child status', serverUrl: 'https://child-status.test',
      accountId: 'alice', currentAccount: true });
    const occurredAt = Date.now();
    const child = createSessionFixture({ id: 'coding-child', encryptionMode: 'plain',
      access: createSessionAccessFixture('owner'), latestTurnStatus: 'failed',
      latestTurnStatusObservedAt: occurredAt,
      lastRuntimeIssue: { v: 1, scope: 'primary_session', status: 'failed', code: 'usage_limit',
        source: 'usage_limit', occurredAt } });
    const response = createPlainSessionByIdResponseFixture(child);
    home.answer(serverId, 'POST /v2/sessions/read-batch', { body: { results: [{ sessionId: child.id,
      detail: { status: 200, body: response },
      turns: { status: 200, body: { v: 1, sessionId: child.id, updatedAt: occurredAt, turns: [] } },
    }] } });
    home.answer(serverId, `/v2/sessions/${child.id}`, { body: response });
    const { createBundledConversationRuntimeHostLease } = await import('@/voice/registry/bundledConversationRuntimeHost');
    const { bindVoiceRuntimeAttemptBinding, createVoiceRuntimeAttemptBindingOwner,
      unbindVoiceRuntimeAttemptBindingIfOwned } = await import('@/voice/binding/voiceConversationBindingStore');
    const adapterId = 'test.voice.provider/conversation';
    const controlSessionId = 'realtime-status';
    const carrierId = 'voice-status-carrier';
    const owner = createVoiceRuntimeAttemptBindingOwner();
    const bind = (targetSessionAddress: { serverId: string; sessionId: string } | null) => bindVoiceRuntimeAttemptBinding({
      owner, binding: { adapterId, controlSessionId, conversationSessionId: carrierId,
        conversationSessionAddress: { serverId, sessionId: carrierId }, targetSessionAddress,
        transcriptMode: 'synthetic', lifetime: 'runtime_attempt', updatedAt: Date.now() },
    });
    bind(null);
    const lease = createBundledConversationRuntimeHostLease();
    const barrier = lease.host.createToolBarrier({ adapterId, controlSessionId, resolveSessionId: () => carrierId,
      submitResults: async () => {}, continueResponse: async () => {} });
    try {
      bind({ serverId, sessionId: child.id });
      const batch = await barrier.run({ responseId: 'status', calls: [{ v: 1, responseId: 'status',
        callId: 'status', order: 0, toolName: 'action_execute', arguments: { actionId: 'session.status.get', input: {} } }] });
      expect(batch.results[0]?.output, JSON.stringify(batch)).toMatchObject({ ok: true, result: { session: {
        id: child.id, latestTurnStatus: 'failed', lastRuntimeIssue: { code: 'usage_limit' },
      } } });
    } finally {
      barrier.dispose();
      lease.revoke();
      unbindVoiceRuntimeAttemptBindingIfOwned({ conversationSessionId: carrierId, owner });
    }
  });

  it.each(['direct', 'generic', 'page-filtered'] as const)('delivers the complete settings catalog through transport-sized Voice discovery pages (%s)', async transport => {
    const serverId = await home.addHome({ name: 'Settings discovery', serverUrl: 'https://settings-discovery.test',
      accountId: 'alice', currentAccount: true });
    home.answer(serverId, 'GET /v2/account/settings', { body: { version: 1, content: { t: 'plain', v: {} } } });
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null, currentServerId: serverId });
    const { createRealtimeToolBarrierForVoiceHandlers } = await import('./defaultRealtimeToolBarrier');
    const barrier = createRealtimeToolBarrierForVoiceHandlers({ handlers,
      readRedactionPrefs: () => ({ shareFilePaths: false, shareSessionSummary: false, sharePermissionRequests: false }),
      submitResults: async () => {}, continueResponse: async () => {},
    });
    const filter = transport === 'page-filtered' ? { pageId: 'homeAdministration' } : {};
    const complete = await createDefaultActionExecutor().execute('settings.list', filter, {
      surface: 'voice', authority: 'account_automation', serverId,
    });
    expect(complete.ok).toBe(true);
    if (!complete.ok) throw new Error('Discovery failed');
    const expected = SettingsDeclarationActionOutputSchemasV1['settings.list'].parse(complete.result);
    expect(new TextEncoder().encode(JSON.stringify(expected)).length).toBeGreaterThan(64 * 1024);
    const items = [];
    let cursor: number | undefined;
    try {
      do {
        const input = { ...filter, maxBytes: Number.MAX_SAFE_INTEGER, ...(cursor ? { cursor } : {}) };
        const callId = `settings-discovery-call-${cursor ?? 0}`;
        const responseId = `settings-discovery-response-${cursor ?? 0}`;
        const outcome = await barrier.run({ responseId, calls: [{ v: 1, responseId, callId, order: 0,
          toolName: transport === 'generic' ? 'action_execute' : 'settings_list',
          arguments: transport === 'generic' ? { actionId: 'settings.list', input } : input,
        }] });
        expect(outcome.results[0]?.status).toBe('success');
        const serialized = JSON.stringify(outcome.results[0]?.output);
        const raw = JSON.parse(serialized);
        expect(raw.ok).toBe(true);
        const page = transport === 'generic' ? raw.result : raw;
        // The Eleven SDK serializes the callback output inside its reliable LiveKit packet.
        expect(new TextEncoder().encode(JSON.stringify({ type: 'client_tool_result',
          tool_call_id: callId, result: serialized, is_error: false })).length).toBeLessThanOrEqual(64 * 1024);
        expect(page.total).toBe(expected.items.length);
        items.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
    } finally { barrier.dispose(); }
    expect(items).toEqual(expected.items);
  });
  it('registers declared Project and administrator Voice entry points through the shared catalog', () => {
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null });
    const control = { actionId: 'projects.list', input: {} };
    expect(resolveVoiceActionExecution(control)?.spec.id).toBe(control.actionId);
    expect(decodeVoiceToolInput('action_execute', control).ok).toBe(true);

    const specs = [
      ...PROJECT_DEFINITION_ACTION_SPECS, ...MACHINE_ADMIN_ACCESS_ACTION_SPECS,
      ...PROJECT_READINESS_ACTION_SPECS_V1, ...PROJECT_CONTEXT_ACTION_SPECS,
    ].map(spec => getActionSpec(spec.id)).filter(spec => spec.surfaces.voice);
    const missing = specs.flatMap(spec => {
      // Routing precedes domain input validation; no effect is invoked by this census.
      const target = resolveVoiceActionExecution({ actionId: spec.id, input: {} });
      return target?.spec.id === spec.id && target.toolName && typeof handlers[target.toolName] === 'function' ? [] : [spec.id];
    });
    expect(missing).toEqual([]);
  });
  it('applies the person’s waiting-sound toggle without a consequential read-back', async () => {
    const serverId = await home.addHome({ name: 'Waiting sound', serverUrl: 'https://waiting-sound.test',
      accountId: 'alice', currentAccount: true });
    const features = createRootLayoutFeaturesResponse();
    tryWriteServerEnabledBitInPlace(features, 'voice', true);
    answerHomeFeatures(serverId, features);
    let content: Extract<AccountSettingsStoredContentEnvelope, { t: 'plain' }> = {
      t: 'plain', v: { voiceSettingsV1: { ...settingsDefaults.voiceSettingsV1, canApproveRequests: true, audibleWaitingCue: true } },
    };
    home.answer(serverId, 'GET /v2/account/settings', { select: () => ({ body: { content, version: 1 } }) });
    home.answer(serverId, 'POST /v2/account/settings', { select: raw => {
      const request = AccountSettingsV2UpdateRequestSchema.parse(raw);
      if (request.content?.t !== 'plain') throw new Error('Expected plain settings');
      content = request.content;
      return { body: { success: true, version: 2 } };
    } });
    const { setVoiceSessionSnapshot, resetVoiceSessionStoreForTests } = await import('@/voice/session/voiceSessionStore');
    setVoiceSessionSnapshot({ adapterId: 'local_conversation', sessionId: 'waiting-sound-call',
      status: 'connected', mode: 'listening', canStop: true });
    const readBacks: string[] = [];
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null, currentServerId: serverId,
      playHostText: async ({ text }) => { readBacks.push(text); return { status: 'completed' as const }; } });
    try {
      const result = JSON.parse(await handlers.action_execute!({ actionId: 'settings.set',
        input: { anchor: 'voiceConversations.waitingSound', value: false } },
      { serverId, effectId: 'waiting-sound-off', turnOrigin: 'person' }));
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { value: false } });
      expect(content.v).toMatchObject({ voiceSettingsV1: { audibleWaitingCue: false } });
      expect(readBacks).toEqual([]);
      expect(home.artifacts(serverId).list()).toEqual([]);
    } finally { resetVoiceSessionStoreForTests(); }
  });
  it('reads back a model-produced permission grant before executing it', async () => {
    const serverId = await home.addHome({ name: 'Permission readback', serverUrl: 'https://permission-readback.test', accountId: 'alice', currentAccount: true });
    const features = createRootLayoutFeaturesResponse();
    tryWriteServerEnabledBitInPlace(features, 'voice', true);
    answerHomeFeatures(serverId, features);
    home.answer(serverId, 'GET /v2/account/settings', { body: { version: 1, content: {
      t: 'plain', v: { voice: { ...settingsDefaults.voice, canApproveRequests: true } },
    } } });
    const machine = createPlainMachineRowFixture({ id: 'machine-1', accountId: 'alice' });
    home.answer(serverId, `/v1/machines/${machine.id}`, { body: { machine } });
    const session = createSessionFixture({
      id: 'permission-target', serverId, active: true,
      agentState: { requests: { 'plan-1': { tool: 'ExitPlanMode', kind: 'user_action', arguments: {}, createdAt: 1 } } },
    });
    const { storage } = await import('@/sync/domains/state/storage');
    storage.getState().applySessions([session]);
    const response = createPlainSessionByIdResponseFixture(session);
    home.answer(serverId, 'POST /v2/sessions/read-batch', { body: { results: [{ sessionId: session.id,
      detail: { status: 200, body: response },
    }] } });
    home.answer(serverId, `/v2/sessions/${session.id}`, { body: response });
    const { setVoiceSessionSnapshot, resetVoiceSessionStoreForTests } = await import('@/voice/session/voiceSessionStore');
    setVoiceSessionSnapshot({ adapterId: 'local_conversation', sessionId: 'permission-call', status: 'connected', mode: 'listening', canStop: true });
    let readBack = false;
    const { createVoiceSpokenDecisionLedger, recordActiveVoiceSpokenRequestObserved, registerActiveVoiceDecisionLedger } = await import('@/sync/ops/actions/voiceActionApprovalAuthority');
    const decisionLedger = createVoiceSpokenDecisionLedger();
    const unregisterLedger = registerActiveVoiceDecisionLedger(decisionLedger);
    const presentedTurn = decisionLedger.beginPersonTurn();
    recordActiveVoiceSpokenRequestObserved(`permission:${session.id}:request`);
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => session.id, currentServerId: serverId,
      decisionLedger,
      playHostText: async ({ text }) => {
        expect(text).toBeTruthy();
        expect(home.artifacts(serverId).list()).toEqual([]);
        readBack = true;
        return { status: 'cancelled' as const };
      },
    });
    try {
      // Permission with sessionTitle only (no sessionId) fails closed.
      const missingSessionIdRefusal = JSON.parse(await handlers.action_execute!({ actionId: 'session.permission.respond',
        input: { sessionTitle: 'Demo', requestId: 'request', decision: 'allow' } },
      { serverId, effectId: 'model-permission-grant-title-only', turnOrigin: 'person', personTurnSeq: presentedTurn }));
      expect(missingSessionIdRefusal).toMatchObject({ ok: false, errorCode: 'present_user_required' });
      // Interrupted read-out (before markReadoutBegun) fails closed even on a new turn.
      const interruptedTurn = decisionLedger.beginPersonTurn();
      const interruptedRefusal = JSON.parse(await handlers.action_execute!({ actionId: 'session.permission.respond',
        input: { sessionId: session.id, requestId: 'request', decision: 'allow' } },
      { serverId, effectId: 'model-permission-grant-interrupted', turnOrigin: 'person', personTurnSeq: interruptedTurn }));
      expect(interruptedRefusal).toMatchObject({ ok: false, errorCode: 'spoken_decision_required' });
      // Plan approval (session.user_action.answer approve) in same turn fails closed.
      const planSameTurnRefusal = JSON.parse(await handlers.action_execute!({ actionId: 'session.user_action.answer',
        input: { sessionId: session.id, requestId: 'plan-1', decision: 'approve' } },
      { serverId, effectId: 'plan-approve-same-turn', turnOrigin: 'person', personTurnSeq: interruptedTurn }));
      expect(planSameTurnRefusal).toMatchObject({ ok: false, errorCode: 'spoken_decision_required' });
      // After read-out completes, a subsequent person turn reaches host read-back.
      decisionLedger.markReadoutBegun();
      const replyTurn = decisionLedger.beginPersonTurn();
      const outcome = JSON.parse(await handlers.action_execute!({ actionId: 'session.permission.respond',
        input: { sessionId: session.id, requestId: 'request', decision: 'allow' } },
      { serverId, effectId: 'model-permission-grant', turnOrigin: 'person', personTurnSeq: replyTurn }));
      expect(readBack, JSON.stringify(outcome)).toBe(true);
      expect(outcome).toMatchObject({ ok: false, errorCode: 'approval_canceled' });
      expect(home.artifacts(serverId).list()).toEqual([]);
    } finally {
      unregisterLedger();
      resetVoiceSessionStoreForTests();
    }
  });
  it.each(['completed', 'declined', 'end', 'unavailable', 'failed', 'not_reached'] as const)(
    'settles native host-summary playback through the real Action owner (%s)', async playback => {
      const serverId = await home.addHome({ name: 'Native readback', serverUrl: 'https://native-readback.test', accountId: 'alice', currentAccount: true });
      const features = createRootLayoutFeaturesResponse();
      tryWriteServerEnabledBitInPlace(features, 'voice', true);
      answerHomeFeatures(serverId, features);
      home.answer(serverId, 'GET /v2/account/settings', { body: { version: 1, content: {
        t: 'plain', v: { voice: { ...settingsDefaults.voice, canApproveRequests: true } },
      } } });
      home.answer(serverId, 'POST /v2/account/settings', { body: { success: true, version: 2 } });
      const { setVoiceSessionSnapshot, resetVoiceSessionStoreForTests, getVoiceSessionSpokenActionConfirmation } = await import('@/voice/session/voiceSessionStore');
      setVoiceSessionSnapshot({ adapterId: 'native-conversation', sessionId: 'native-call', status: 'connected', mode: 'listening', canStop: true });
      let readBacks = 0;
      let finish!: () => void;
      let started!: () => void;
      const speaking = new Promise<void>(resolve => { started = resolve; });
      const drain = new Promise<void>(resolve => { finish = resolve; });
      const controller = new AbortController();
      const playbackFailure = Object.assign(new Error('fixture_tts_failed'),
        createVoiceMachineError({ kind: 'tts_failed', reason: 'fixture_tts_failed' }));
      const handlers = createVoiceToolHandlers({ resolveSessionId: () => null, currentServerId: serverId,
        playHostText: async ({ text }: { text: string; signal: AbortSignal }) => {
          readBacks++;
          if (playback === 'unavailable') return { status: 'unavailable' as const, code: 'host_text_playback_unavailable' as const };
          expect(text).toBeTruthy();
          expect(getVoiceSessionSpokenActionConfirmation()?.readPending()).not.toBeNull();
          started();
          await drain;
          if (playback === 'failed') throw playbackFailure;
          return { status: playback === 'declined' || playback === 'end' ? 'cancelled' as const : 'completed' as const };
        },
      });
      let noteApproval!: () => void;
      const approval = new Promise<void>(resolve => { noteApproval = resolve; });
      home.artifacts(serverId).afterNextCreate(async () => { noteApproval(); });
      const pending = handlers.action_execute!({
        actionId: 'settings.set', input: { anchor: playback === 'not_reached' ? '' : 'voiceConversations.minSpeechMs', value: 1100 },
      }, { serverId, effectId: 'native-readback-request', signal: controller.signal, turnOrigin: 'person' });
      try {
        if (playback === 'not_reached') {
          expect(JSON.parse(await pending)).toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
          expect(readBacks).toBe(0);
          expect(home.artifacts(serverId).list()).toEqual([]);
          expect(home.requests.filter(request => request.method === 'POST' && request.path === '/v2/account/settings')).toEqual([]);
        } else if (playback === 'unavailable') {
          const observed = await Promise.race([approval.then(() => 'ask'), pending.then(() => 'unexpected_settlement')]);
          expect(observed).toBe('ask');
          expect(getVoiceSessionSpokenActionConfirmation()?.readPending()).toBeNull();
        } else {
          const next = await Promise.race([speaking.then(() => 'speaking'), pending]);
          expect(next).toBe('speaking');
          expect(readBacks).toBe(1);
          expect(home.requests.filter(request => request.method === 'POST')).toEqual([]);
          if (playback === 'end') resetVoiceSessionStoreForTests();
          finish();
          if (playback === 'failed') {
            await expect(pending).rejects.toBe(playbackFailure);
            expect(getVoiceSessionSpokenActionConfirmation()?.readPending()).toBeNull();
          } else {
            const outcome = JSON.parse(await pending);
            expect(outcome).toMatchObject(playback === 'completed'
              ? { ok: true }
              : { ok: false, errorCode: playback === 'declined' ? 'approval_canceled' : 'cancelled' });
            expect(getVoiceSessionSpokenActionConfirmation()?.readPending() ?? null).toBeNull();
          }
          expect(home.requests.filter(request => request.method === 'POST' && request.path === '/v2/account/settings')).toHaveLength(playback === 'completed' ? 1 : 0);
          expect(home.artifacts(serverId).list()).toEqual([]);
        }
      } finally {
        finish(); controller.abort(); await pending.catch(() => {}); resetVoiceSessionStoreForTests();
      }
    });
  it.each(['voice-on', 'synthetic', 'voice-off', 'coding-agent', 'admitted-on', 'admitted-off', 'mcp-on', 'mcp-off', 'mcp-scalar-setting', 'mcp-synthetic',
    'mcp-rejected', 'mcp-brief-rejected', 'mcp-dismissed', 'mcp-canceled', 'mcp-ended', 'mcp-retired', 'native-approved'] as const)(
    'uses the live person Voice request and keeps other requesters inline (%s)', async source => {
      const serverId = await home.addHome({ name: 'Spoken settings', serverUrl: 'https://spoken-settings.test',
        accountId: 'alice', currentAccount: true });
      const features = createRootLayoutFeaturesResponse();
      expect(tryWriteServerEnabledBitInPlace(features, 'voice', true)).toBe(true);
      answerHomeFeatures(serverId, features);
      let content: Extract<AccountSettingsStoredContentEnvelope, { t: 'plain' }> = {
        t: 'plain', v: { voiceSettingsV1: { ...settingsDefaults.voice,
          audibleWaitingCue: source === 'mcp-scalar-setting',
          canApproveRequests: source !== 'voice-off' && source !== 'mcp-off' && source !== 'mcp-scalar-setting'
            && source !== 'mcp-brief-rejected' } },
      };
      let version = 1;
      home.answer(serverId, 'GET /v2/account/settings', { select: () => ({ body: { content, version } }) });
      home.answer(serverId, 'POST /v2/account/settings', { select: raw => {
        const request = AccountSettingsV2UpdateRequestSchema.parse(raw);
        expect(request.expectedVersion).toBe(version);
        if (request.content?.t !== 'plain') throw new Error('Expected the plain settings fixture');
        content = request.content;
        return { body: { success: true, version: ++version } };
      } });
      const { setVoiceSessionSnapshot, resetVoiceSessionStoreForTests } = await import('@/voice/session/voiceSessionStore');
      setVoiceSessionSnapshot({ adapterId: 'local_conversation', sessionId: 'live-person-call',
        status: 'connected', mode: 'listening', canStop: true });
      const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
      const admittedAccount = await captureLazyActionAccountContext(serverId);
      const lifetime = admittedAccount.accountLifetime;
      const { DaemonVoiceAgentClient } = await import('@/voice/agent/daemonVoiceAgentClient');
      const runController = new AbortController();
      const heard: string[] = [];
      const admittedHandle: import('@/voice/agent/types').VoiceAgentHandle = {
        signal: runController.signal,
        accountLifetime: lifetime, transcriptEpoch: 0, metadataSessionId: null,
        client: new DaemonVoiceAgentClient(lifetime.scope), voiceAgentId: 'admitted-run', backend: 'daemon',
        rpcSessionId: 'voice-carrier', agentBackendId: 'codex', toolTurnContext: { current: {
          turnOrigin: source === 'mcp-synthetic' ? 'synthetic' : 'person', playHostText: async ({ text }) => {
            heard.push(text);
            return { status: 'completed' as const };
          } } },
        actionInvocation: { caller: { kind: 'host' }, surface: 'voice',
          authority: source === 'admitted-on' || source === 'mcp-on' || source === 'mcp-synthetic' ? 'present_user' : 'account_automation' },
      };
      const handlers = createVoiceToolHandlers({ resolveSessionId: () => null, currentServerId: serverId,
        ...(source === 'admitted-on' || source === 'admitted-off' ? { readVoiceAgentHandle: () => admittedHandle } : {}),
        playHostText: async () => ({ status: 'completed' as const }) });
      let noteApproval!: () => void;
      const approvalCreated = new Promise<void>(resolve => { noteApproval = resolve; });
      home.artifacts(serverId).afterNextCreate(async () => { noteApproval(); });
      const controller = new AbortController();
      const input = source === 'mcp-scalar-setting'
        ? { anchor: 'voiceConversations.waitingSound', value: false }
        : { anchor: 'voiceConversations.minSpeechMs', value: 1100 };
      const { Modal } = await import('@/modal');
      let review: Parameters<Parameters<typeof Modal.registerProvider>[0]['showModal']>[0] | undefined;
      const hiddenReviews: string[] = [];
      const unregisterReview = Modal.registerProvider({
        showModal: config => { review = config; return 'voice-action-review'; },
        hideModal: id => { hiddenReviews.push(id); }, hideAllModals: () => {}, updateCustomModalProps: () => {},
      });
      const { createVoiceRunActionReverseHandler } = await import('@/voice/agent/voiceRunActionReverseHandler');
      const nativeRequest = source.startsWith('mcp-') || source === 'native-approved';
      const dispatch = (actionId: string, actionInput: unknown, actionRequestId: string) =>
        createVoiceRunActionReverseHandler(admittedHandle, 'live-person-call')({ v: 1, actionId, input: actionInput,
          voiceRun: { runId: 'admitted-run', sessionId: 'voice-carrier', occurrenceId: 'run-occurrence', turnId: 'turn',
            actionRequestId } }, { signal: controller.signal }).then(value => value.execution);
      if (source === 'mcp-scalar-setting') {
        expect(await dispatch('settings.list', { query: 'Waiting sound' }, 'discover-waiting-sound')).toMatchObject({
          ok: true, result: { items: [{ anchor: input.anchor, writable: true }] },
        });
      }
      const voice = source === 'native-approved'
        ? await (await import('@/dev/testkit/harness/nativeVoiceActionHarness')).createNativeVoiceActionHarness(dispatch) : null;
      const nativeStart = voice ? await voice.manager.start({ backendTarget: { kind: 'builtInAgent', agentId: 'codex' },
        chatModelId: 'fixture', commitModelId: 'fixture', permissionIntent: 'read-only', idleTtlSeconds: 60, initialContext: '' }) : null;
      const nativeTurn = voice && nativeStart ? voice.manager.sendTurn({ voiceAgentId: nativeStart.voiceAgentId,
        userText: 'Change the setting after I review it' }) : null;
      void nativeTurn?.catch(() => {});
      if (voice) await voice.native.waitForInputs(1);
      const pending = voice ? voice.native.opens[0]!.functionTools![0]!.call({ t: 'settings_set', args: input },
        { callId: 'native-reviewed-settings' })
        : nativeRequest
        ? dispatch(source === 'mcp-brief-rejected' ? 'ui.voice_global.brief.request' : 'settings.set',
          source === 'mcp-brief-rejected' ? {} : source === 'mcp-scalar-setting' ? { ...input, key: 'label-word' } : input,
          'live-person-request')
        : source === 'coding-agent'
        ? createDefaultActionExecutor().execute('settings.set', input, {
          surface: 'agent', serverId, actionRequestId: 'coding-session-request', signal: controller.signal,
        }).then(result => result)
        : handlers.action_execute!({ actionId: 'settings.set', input }, {
          serverId, effectId: 'live-person-request', signal: controller.signal,
          turnOrigin: source === 'synthetic' ? 'synthetic' : 'person',
        }).then(value => JSON.parse(value));
      try {
        const outcome = await Promise.race([
          pending.then(value => ({ kind: 'settled', value })),
          approvalCreated.then(() => ({ kind: 'approval' })),
        ]);
        if (source === 'voice-on' || source === 'admitted-on' || source === 'mcp-on') {
          expect(outcome).toMatchObject({ kind: 'settled', value: { ok: true,
            result: { anchor: input.anchor, value: input.value } } });
          expect(home.artifacts(serverId).list()).toEqual([]);
          expect(version).toBe(2);
          expect(heard).not.toContain(t('voiceSurface.approvalTapRequired'));
        } else {
          expect(outcome).toEqual({ kind: 'approval' });
          expect(version).toBe(1);
          const asks = home.artifacts(serverId).list();
          expect(asks).toHaveLength(1);
          if (nativeRequest) {
            let stop = () => {};
            const observing = new Promise<void>(resolve => {
              const check = () => {
                if (!home.requests.some(request => request.method === 'GET' && request.path === `/v1/artifacts/${asks[0]!.id}`)) return;
                stop(); resolve();
              };
              stop = home.subscribe(check);
              check();
            });
            try {
              expect(await Promise.race([observing.then(() => 'observing'), pending.then(() => 'settled')])).toBe('observing');
            } finally { stop(); }
            await waitForHomeGovernance(() => expect(review).toMatchObject({ type: 'custom',
              props: { artifactId: asks[0]!.id, serverId }, chrome: { testID: 'approvals.in-place.modal' } }));
          }
          if (source === 'mcp-off') {
            expect(await dispatch('approval.request.get', { artifactId: asks[0]!.id }, 'read-pending-ask')).toMatchObject({
              ok: true, result: { request: { status: 'open' }, voiceApprovalGuidance: 'tap_required' },
            });
          }
          if (source === 'mcp-off' || source === 'mcp-brief-rejected' || source === 'mcp-scalar-setting') {
            expect(heard).toEqual([t('voiceSurface.approvalTapRequired')]);
            expect(version).toBe(1);
          }
          if (source === 'coding-agent') expect(heard).toEqual([]);
          if (source === 'mcp-dismissed') {
            if (review?.type === 'custom') review.onRequestClose?.();
            expect(await pending).toMatchObject({ ok: false, errorCode: 'cancelled' });
            expect(hiddenReviews).toEqual(['voice-action-review']);
            expect(ApprovalRequestSchema.parse(JSON.parse(home.artifacts(serverId).readPlainBody(asks[0]!.id)!)))
              .toMatchObject({ status: 'open' });
            expect(version).toBe(1);
            return;
          }
          if (source === 'mcp-canceled' || source === 'mcp-ended' || source === 'mcp-retired') {
            if (source === 'mcp-canceled') controller.abort();
            else if (source === 'mcp-ended') runController.abort();
            else await home.switchAccount(serverId, 'bob');
            expect(await pending).toMatchObject({ ok: false });
            expect(hiddenReviews).toEqual(['voice-action-review']);
            expect(version).toBe(1);
            expect(ApprovalRequestSchema.parse(JSON.parse(home.artifacts(serverId).readPlainBody(asks[0]!.id)!)))
              .toMatchObject({ status: 'open' });
            return;
          }
          expect(await createDefaultActionExecutor().execute('approval.request.decide', {
            artifactId: asks[0]!.id, decision: source === 'mcp-rejected' || source === 'mcp-brief-rejected' ? 'reject' : 'approve',
          }, { surface: 'ui', serverId, actionCaller: { kind: 'host' } })).toMatchObject({ ok: true });
          if (nativeRequest) {
            // SPAWN-QUEUED-DUP-1113 option A: a native Action awaits its reviewed result.
            const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
            publishHomeAccountChange(serverId, [asks[0]!.id]);
            expect(await pending).toMatchObject(source === 'mcp-rejected' || source === 'mcp-brief-rejected'
              ? { ok: false, errorCode: 'approval_rejected' }
              : { ok: true, result: { anchor: input.anchor, value: input.value } });
            expect(hiddenReviews).toEqual(['voice-action-review']);
          } else {
            expect(await pending).toMatchObject({ ok: true, result: { kind: 'approval_request_created',
              artifactId: asks[0]!.id, actionId: 'settings.set' } });
          }
          expect(version).toBe(source === 'mcp-rejected' || source === 'mcp-brief-rejected' ? 1 : 2);
          if (source === 'mcp-scalar-setting') expect(content.v.voiceSettingsV1).toMatchObject({ audibleWaitingCue: false });
          expect(home.artifacts(serverId).list()).toHaveLength(1);
        }
        if (voice) voice.native.complete('The reviewed setting was updated.');
        if (nativeTurn) await expect(nativeTurn).resolves.toMatchObject({ assistantText: 'The reviewed setting was updated.' });
      } finally {
        unregisterReview();
        admittedAccount.dispose();
        controller.abort();
        await pending.catch(() => undefined);
        if (voice) await voice.dispose();
        resetVoiceSessionStoreForTests();
      }
    },
  );
  it.each(['wrong-run', 'wrong-session', 'retired-account', 'ordinary-run', 'invalid-mounted-input'] as const)(
    'refuses a shared MCP Action outside its admitted Voice handle (%s)', async source => {
      const serverId = await home.addHome({ name: 'Voice handle binding', serverUrl: 'https://voice-handle-binding.test',
        accountId: 'alice', currentAccount: true });
      const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
      const account = await captureLazyActionAccountContext(serverId);
      const { DaemonVoiceAgentClient } = await import('@/voice/agent/daemonVoiceAgentClient');
      const handle: import('@/voice/agent/types').VoiceAgentHandle = {
        accountLifetime: account.accountLifetime, transcriptEpoch: 0, metadataSessionId: null,
        client: new DaemonVoiceAgentClient(account.accountLifetime.scope), voiceAgentId: 'admitted-run', backend: 'daemon',
        rpcSessionId: 'voice-carrier', agentBackendId: 'codex',
        ...(source === 'ordinary-run' ? {} : { actionInvocation: {
          caller: { kind: 'host' as const }, surface: 'voice' as const, authority: 'present_user' as const } }),
      };
      try {
        if (source === 'retired-account') await home.switchAccount(serverId, 'bob');
        const { createVoiceRunActionReverseHandler } = await import('@/voice/agent/voiceRunActionReverseHandler');
        expect(await createVoiceRunActionReverseHandler(handle, 'voice-control')({ v: 1,
          actionId: source === 'invalid-mounted-input' ? 'action.invoke' : 'settings.set',
          input: source === 'invalid-mounted-input' ? {} : { anchor: 'voiceConversations.minSpeechMs', value: 1100 },
          voiceRun: { runId: source === 'wrong-run' ? 'another-run' : 'admitted-run',
            sessionId: source === 'wrong-session' ? 'another-session' : 'voice-carrier', occurrenceId: 'run-occurrence',
            turnId: 'turn', actionRequestId: 'effect' } }, { signal: new AbortController().signal }))
          .toMatchObject({ v: 1, execution: { ok: false,
            errorCode: source === 'ordinary-run' ? 'admission_unavailable'
              : source === 'invalid-mounted-input' ? 'invalid_parameters' : 'target_unavailable',
            ...(source === 'invalid-mounted-input' ? { error: 'invalid_parameters' } : {}) } });
        expect(home.requests.filter(request => request.method === 'POST' && request.path === '/v2/account/settings')).toEqual([]);
      } finally { account.dispose(); }
    },
  );
  it.each([
    { actionId: 'settings.set', input: { anchor: 'voiceConversations.canApproveRequests', value: false } },
    { actionId: 'notifications.webhooks.remove', input: { channelId: 'spoken-webhook-removal' } },
    { actionId: 'session.manager.set', input: { sessionId: { selector: 'self' },
      managerSessionId: null, expectedManagerSessionId: 'previous-manager' } },
  ] as const)('asks for a spoken read-back before the exact consequential operation ($actionId)', async operation => {
    const serverId = await home.addHome({ name: 'Read-back Home', serverUrl: 'https://spoken-readback.test',
      accountId: 'alice', currentAccount: true });
    const features = createRootLayoutFeaturesResponse();
    expect(tryWriteServerEnabledBitInPlace(features, 'voice', true)).toBe(true);
    answerHomeFeatures(serverId, features);
    let content: Extract<AccountSettingsStoredContentEnvelope, { t: 'plain' }> = {
      t: 'plain', v: { voice: { ...settingsDefaults.voice, canApproveRequests: true } },
    };
    let version = 1;
    let catalog = NotificationChannelCatalogRecordV1Schema.parse({ v: 1, channels: [{ v: 1,
      id: 'spoken-webhook-removal', kind: 'webhook', url: 'https://spoken-hook.test/notify', enabled: true,
      topics: {}, readyIncludeMessageText: false, requestIncludeMessageText: false, signingSecretRef: null }] });
    let revision = 1;
    home.answer(serverId, 'GET /v2/account/settings', { select: () => ({ body: { version, content } }) });
    home.answer(serverId, 'POST /v2/account/settings', { select: raw => {
      const update = AccountSettingsV2UpdateRequestSchema.parse(raw);
      expect(update.expectedVersion).toBe(version);
      if (update.content?.t !== 'plain') throw new Error('Expected Plain settings');
      content = update.content;
      return { body: { success: true, version: ++version } };
    } });
    home.answer(serverId, `GET ${NOTIFICATION_CHANNELS_ROUTE_V1}`, {
      select: () => ({ body: { status: 'present', revision, content: { t: 'plain', v: catalog } } }),
    });
    home.answer(serverId, `POST ${NOTIFICATION_CHANNELS_ROUTE_V1}`, { select: raw => {
      const mutation = NotificationChannelCatalogMutationV1Schema.parse(raw);
      expect(mutation.expectedRevision).toBe(revision);
      if (mutation.content?.t !== 'plain') throw new Error('Expected Plain notification catalog');
      catalog = mutation.content.v;
      return { body: { status: 'updated', revision: ++revision, cursor: revision } };
    } });
    home.answer(serverId, 'POST /v1/sessions/original/manager', {
      body: { ok: true, sessionId: 'original', managerSessionId: null, attachedAt: null },
    });
    home.answer(serverId, 'POST /v1/sessions/replacement/manager', {
      body: { ok: true, sessionId: 'replacement', managerSessionId: null, attachedAt: null },
    });
    const { setVoiceSessionSnapshot, resetVoiceSessionStoreForTests } = await import('@/voice/session/voiceSessionStore');
    setVoiceSessionSnapshot({ adapterId: 'local_conversation', sessionId: 'live-readback-call',
      status: 'connected', mode: 'listening', canStop: true });
    const effects = () => home.requests.filter(request => request.method === 'POST' || request.method === 'DELETE');
    let selectedSessionId = 'original';
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => selectedSessionId, currentServerId: serverId,
      playHostText: async ({ text }) => {
        expect(text).toBeTruthy();
        expect(effects()).toEqual([]);
        // A pane change during playback never changes the captured operation.
        selectedSessionId = 'replacement';
        return { status: 'completed' as const };
      },
    });
    let noteApproval!: () => void;
    const approvalCreated = new Promise<void>(resolve => { noteApproval = resolve; });
    home.artifacts(serverId).afterNextCreate(async () => { noteApproval(); });
    const controller = new AbortController();
    const pending = handlers.action_execute!(operation, { serverId, effectId: 'readback-request', signal: controller.signal, turnOrigin: 'person' });
    try {
      const outcome = await Promise.race([
        pending.then(value => JSON.parse(value)),
        approvalCreated.then(() => ({ kind: 'unexpected_approval_artifact' })),
      ]);
      expect(outcome, JSON.stringify(outcome)).toMatchObject({ ok: true, result: operation.actionId === 'settings.set'
        ? { anchor: operation.input.anchor, value: false } : operation.actionId === 'notifications.webhooks.remove'
          ? { channelId: operation.input.channelId } : {} });
      expect(home.artifacts(serverId).list()).toEqual([]);
      expect(effects()).toHaveLength(1);
      if (operation.actionId === 'settings.set') expect(version).toBe(2);
      else if (operation.actionId === 'notifications.webhooks.remove') {
        expect(revision).toBe(2); expect(catalog.channels).toEqual([]);
      } else {
        expect(home.requestsFor('/v1/sessions/original/manager')).toHaveLength(1);
        expect(home.requestsFor('/v1/sessions/replacement/manager')).toHaveLength(0);
      }
    } finally {
      controller.abort();
      await pending.catch(() => undefined);
      resetVoiceSessionStoreForTests();
    }
  });
  it('projects every public review-comment operation through the same Voice resolver and handler', () => {
    const tools = listVoiceToolActionSpecs();
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null });
    for (const id of [
      'reviews.comments.create', 'reviews.comments.list', 'reviews.comments.get', 'reviews.comments.transition',
      'reviews.comments.edit', 'reviews.comments.reply', 'reviews.comments.redact', 'reviews.comments.setDisposition',
      'reviews.comments.attachEvidence', 'reviews.comments.bulkTransition',
    ] as const) {
      const spec = getActionSpec(id);
      const input = JSON.parse(spec.examples?.voice?.argsExample ?? '{}');
      expect(spec.inputSchema.safeParse(input).success, id).toBe(true);
      expect(tools.some(tool => tool.id === id), id).toBe(true);
      const resolved = resolveVoiceActionExecution({ actionId: id, input });
      expect(resolved?.spec.id, id).toBe(id);
      expect(handlers[resolved?.toolName ?? ''], id).toBeTypeOf('function');
    }
    expect(resolveVoiceActionExecution({ actionId: 'reviews.comments.claimPublicationDispatch', input: {} })).toBeNull();
    // PLAN §3.5 intentionally excludes these operations from Voice.
    for (const id of ['session.roles.apply_to_reports', 'roles.create', 'roles.update', 'roles.delete',
      'roles.override.set', 'roles.override.reset', 'launch_profiles.publish', 'session.approval_reviewer.set'] as const) {
      expect(tools.some(tool => tool.id === id), id).toBe(false);
    }
  });
  it('reads a review comment through generic Voice and the real HTTP owner', async () => {
    const serverId = await home.addHome({ name: 'Review Voice Home', serverUrl: 'https://review-voice.test', accountId: 'alice', currentAccount: true });
    const row = buildReviewCommentFixture({ accountId: 'alice' });
    home.answer(serverId, '/v1/reviews/comments/comment-1?stored=true&includeHistory=true', {
      body: { comment: storePlainReviewCommentFixture(row) },
    });
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => 'review-session', currentServerId: serverId });
    const read = JSON.parse(await handlers.action_execute!({ actionId: 'reviews.comments.get', input: { commentId: row.id } }, { serverId }));
    expect(read).toMatchObject({ ok: true, result: { comment: { id: row.id, body: row.body } } });
  });
  it('applies an empty accepted selection through generic Voice and the real HTTP owner', async () => {
    const serverId = await home.addHome({ name: 'Review apply Voice Home', serverUrl: 'https://review-apply-voice.test', accountId: 'alice', currentAccount: true });
    home.answer(serverId, 'GET /v1/reviews/comments', {
      select(_body, request) {
        expect(Object.fromEntries(new URL(request.url).searchParams)).toMatchObject({
          sessionId: 'review-session', runId: 'review-1', includeHistory: 'true', stored: 'true',
        });
        return { body: { items: [], cursor: null } };
      },
    });
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => 'review-session', currentServerId: serverId });
    const applied = JSON.parse(await handlers.action_execute!({ actionId: 'review.apply', input: {
      sessionId: 'review-session', reviews: [{ runId: 'review-1', findings: [] }],
    } }, { serverId }));
    expect(applied).toEqual(expect.objectContaining({ ok: true, result: { status: 'unchanged', commentIds: [] } }));
  });
  it.each(['work.view.select', 'work.recent.show_more', 'work.map.expand'] as const)('routes %s to the Session presentation owner and refuses an unbound client', async kind => {
    const serverId = await home.addHome({ name: 'Presentation Voice Home', serverUrl: 'https://presentation-voice.test', accountId: 'alice', currentAccount: true });
    const input = { intent: { kind, ...(kind === 'work.view.select' ? { view: 'map' } : {}) } };
    expect(getActionSpec('session.presentation.apply').inputSchema.safeParse(input).success).toBe(true);
    expect(resolveVoiceActionExecution({ actionId: 'session.presentation.apply', input })?.spec.id).toBe('session.presentation.apply');
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null, currentServerId: serverId });
    expect(JSON.parse(await handlers.action_execute!({ actionId: 'session.presentation.apply', input }, { serverId })))
      .toMatchObject({ ok: false, errorCode: 'session_not_selected' });
  });
  it.each(['ui', 'voice', 'voice-between-turns', 'voice-disabled'] as const)('discovers a displayed Voice preference and settles its approval through %s', async decisionPath => {
    expect(isActionDiscoverableOnToolSurface(getActionSpec('settings.list'), 'agent')).toBe(true);
    const serverId = await home.addHome({ name: 'Global Voice settings', serverUrl: 'https://global-voice-settings.test',
      accountId: 'alice', currentAccount: true, hostedVoiceEnabled: false });
    let content: Extract<AccountSettingsStoredContentEnvelope, { t: 'plain' }> = {
      t: 'plain', v: { voice: { ...settingsDefaults.voice, canApproveRequests: decisionPath !== 'voice-disabled' }, favoriteMachines: ['keep-neighbor'] },
    };
    let version = 1;
    home.answer(serverId, 'GET /v2/account/settings', { select: () => ({ body: { content, version } }) });
    home.answer(serverId, 'POST /v2/account/settings', { select: raw => {
      const request = AccountSettingsV2UpdateRequestSchema.parse(raw);
      expect(request.expectedVersion).toBe(version);
      if (!request.content || request.content.t !== 'plain') throw new Error('Expected a plain Account fixture');
      content = request.content;
      return { body: { success: true, version: ++version } };
    } });
    const { createVoiceSpokenDecisionLedger } = await import('@/sync/ops/actions/voiceActionApprovalAuthority');
    const decisionLedger = createVoiceSpokenDecisionLedger();
    const requestTurn = decisionLedger.beginPersonTurn();
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null, currentServerId: serverId, decisionLedger });
    const listed = JSON.parse(await handlers.settings_list!({ pageId: 'voiceConversations' }));
    expect(listed.ok).toBe(true);
    const declaration = SettingsDeclarationActionOutputSchemasV1['settings.list'].parse({ items: listed.items }).items
      .find(item => item.title === 'Ignore sounds shorter than');
    expect(declaration, JSON.stringify(declaration)).toMatchObject({ anchor: 'voiceConversations.minSpeechMs', readable: true, writable: true });
    if (!declaration) throw new Error('The displayed Voice preference was not discoverable');
    const input = { anchor: declaration.anchor };
    const before = JSON.parse(await handlers.settings_get!(input));
    expect(before).toMatchObject({ ok: true, value: 1000 });
    let created!: () => void;
    const askCreated = new Promise<void>(resolve => { created = resolve; });
    home.artifacts(serverId).afterNextCreate(async () => { created(); });
    const pending = handlers.settings_set!({ ...input, value: 1100 }, { effectId: 'global-voice-settings-write' });
    expect(await Promise.race([askCreated.then(() => 'created'), pending])).toBe('created');
    const ask = home.artifacts(serverId).list().find(row => {
      const parsed = ApprovalRequestSchema.safeParse(JSON.parse(home.artifacts(serverId).readPlainBody(row.id) ?? 'null'));
      return parsed.success && parsed.data.actionId === 'settings.set';
    });
    if (!ask) throw new Error('The model-dispatched setting must create an Ask');
    expect(version).toBe(1);
    expect(JSON.parse(await handlers.settings_get!(input))).toMatchObject({ ok: true, value: 1000 });
    expect(ApprovalRequestSchema.parse(JSON.parse(home.artifacts(serverId).readPlainBody(ask.id) ?? 'null')))
      .toMatchObject({ status: 'open', actionId: 'settings.set', requestedSurface: 'voice',
        executionOriginV1: { authority: resolveInvocationAuthority({ credential: 'account', surface: 'voice',
          actionId: 'settings.set', voiceCanApproveRequests: decisionPath !== 'voice-disabled' }) } });
    // Discover the actual Account Ask through the same tools available to the
    // Voice agent; native Session updates are not its source of truth.
    const queue = JSON.parse(await handlers.approval_request_list!({ status: 'open' }, { turnOrigin: 'person', personTurnSeq: requestTurn }));
    expect(queue.ok).toBe(true);
    expect(JSON.stringify(queue)).toContain(ask.id);
    const request = JSON.parse(await handlers.approval_request_get!({ artifactId: ask.id }, { turnOrigin: 'person', personTurnSeq: requestTurn }));
    const expectedGuidance = decisionPath === 'voice-disabled' ? 'tap_required' : 'spoken_decision';
    const { ok: queueOk, voiceApprovalGuidance: queueGuidance, ...queueBody } = queue;
    const { ok: requestOk, voiceApprovalGuidance: requestGuidance, ...requestBody } = request;
    expect(queueOk && requestOk).toBe(true);
    const queueSchema = getActionSpec('approval.request.list').outputSchema;
    const requestSchema = getActionSpec('approval.request.get').outputSchema;
    if (!queueSchema || !requestSchema) throw new Error('Expected canonical approval output schemas');
    expect(queueSchema.parse(queueBody)).toMatchObject({
      items: [expect.objectContaining({ artifactId: ask.id, status: 'open', actionId: 'settings.set' })],
    });
    expect(requestSchema.parse(requestBody)).toMatchObject({
      artifactId: ask.id, request: { status: 'open', actionArgs: { anchor: declaration.anchor, value: 1100 } },
    });
    expect(queueGuidance).toBe(expectedGuidance);
    expect(requestGuidance).toBe(expectedGuidance);
    const results = [{ t: 'approval_request_list', args: { status: 'open' }, result: queue },
      { t: 'approval_request_get', args: { artifactId: ask.id }, result: request }];
    const privacy = { shareFilePaths: false, shareSessionSummary: false, sharePermissionRequests: true };
    const context = parseVoiceToolResultsFollowUp(buildToolResultsFollowUpPrompt(results, privacy));
    expect(JSON.stringify(context)).toContain(ask.id);
    expect(JSON.stringify(context)).toContain(requestBody.request.summary);
    expect(context).toMatchObject({ toolResults: [
      { result: { voiceApprovalGuidance: expectedGuidance } },
      { result: { voiceApprovalGuidance: expectedGuidance } },
    ] });
    // Permission sharing admits the request presentation, not its raw effect
    // operands or stored preview. The Voice policy forces tool-argument redaction.
    expect(JSON.stringify(context)).not.toContain('"actionArgs"');
    expect(JSON.stringify(context)).not.toContain('"preview"');
    const withheld = buildToolResultsFollowUpPrompt(results, { ...privacy, sharePermissionRequests: false });
    expect(withheld).not.toContain(ask.id);
    expect(withheld).not.toContain(declaration.anchor);
    if (decisionPath === 'voice-disabled') {
      const { storage } = await import('@/sync/domains/state/storage');
      storage.getState().applySettingsLocal({ voice: { ...storage.getState().settings.voice, canApproveRequests: false } });
      const refused = JSON.parse(await handlers.approval_request_decide!({ artifactId: ask.id, decision: 'approve' }));
      expect(refused).toMatchObject({ ok: false, errorCode: 'present_user_required' });
      expect(ApprovalRequestSchema.parse(JSON.parse(home.artifacts(serverId).readPlainBody(ask.id) ?? 'null')).status).toBe('open');
      expect(version).toBe(1);
    }
    if (decisionPath === 'voice') {
      const sameTurnRefusal = JSON.parse(await handlers.action_execute!({
        actionId: 'approval.request.decide', input: { artifactId: ask.id, decision: 'approve' },
      }, { turnOrigin: 'person', personTurnSeq: requestTurn }));
      expect(sameTurnRefusal, 'Voice must refuse same-turn self-approval').toMatchObject({ ok: false, errorCode: 'spoken_decision_required' });
      expect(ApprovalRequestSchema.parse(JSON.parse(home.artifacts(serverId).readPlainBody(ask.id) ?? 'null')).status)
        .toBe('open');
      expect(version).toBe(1);
      for (const turnOrigin of ['synthetic', 'before_person_input'] as const) {
        const refusal = JSON.parse(await handlers.action_execute!({
          actionId: 'approval.request.decide', input: { artifactId: ask.id, decision: 'approve' },
        }, { turnOrigin }));
        expect(refusal, 'Voice must preserve the turn refusal').toMatchObject({ ok: false, errorCode: 'present_user_required' });
        expect(ApprovalRequestSchema.parse(JSON.parse(home.artifacts(serverId).readPlainBody(ask.id) ?? 'null')).status)
          .toBe('open');
        expect(version).toBe(1);
      }
    }
    if (decisionPath === 'voice-between-turns') {
      const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
      const { createVoiceRunActionReverseHandler } = await import('@/voice/agent/voiceRunActionReverseHandler');
      const { DaemonVoiceAgentClient } = await import('@/voice/agent/daemonVoiceAgentClient');
      const mountedAccount = await captureLazyActionAccountContext(serverId);
      try {
        const handle: import('@/voice/agent/types').VoiceAgentHandle = {
          client: new DaemonVoiceAgentClient(mountedAccount.accountLifetime.scope),
          accountLifetime: mountedAccount.accountLifetime, voiceAgentId: 'voice-run', rpcSessionId: 'voice-session',
          backend: 'daemon', transcriptEpoch: 0, metadataSessionId: null, agentBackendId: 'codex',
          actionInvocation: { caller: { kind: 'host' }, surface: 'voice', authority: 'present_user' },
          toolTurnContext: {},
        };
        const receive = createVoiceRunActionReverseHandler(handle, 'voice-control');
        const result = await receive({ v: 1, actionId: 'approval.request.decide',
          input: { artifactId: ask.id, decision: 'approve' },
          voiceRun: { runId: handle.voiceAgentId, sessionId: handle.rpcSessionId,
            occurrenceId: 'voice-occurrence', turnId: 'voice-turn', actionRequestId: 'voice-request' },
        }, { signal: new AbortController().signal });
        expect(result, 'Voice must preserve the turn refusal').toMatchObject({ v: 1, execution: { ok: false, errorCode: 'present_user_required' } });
        expect(ApprovalRequestSchema.parse(JSON.parse(home.artifacts(serverId).readPlainBody(ask.id) ?? 'null')).status)
          .toBe('open');
        expect(version).toBe(1);
      } finally { mountedAccount.dispose(); }
    }
    if (decisionPath === 'voice') decisionLedger.markReadoutBegun();
    const replyTurn = decisionPath === 'voice' ? decisionLedger.beginPersonTurn() : undefined;
    const decided = decisionPath === 'voice'
      ? JSON.parse(await handlers.approval_request_decide!({ artifactId: ask.id, decision: 'approve' }, { turnOrigin: 'person', personTurnSeq: replyTurn }))
      : await createDefaultActionExecutor().execute('approval.request.decide', {
        artifactId: ask.id, decision: 'approve',
      }, { surface: 'ui', serverId, authority: 'present_user', actionCaller: { kind: 'host' } });
    expect(decided).toMatchObject({ ok: true });
    expect(JSON.parse(await pending)).toMatchObject({ ok: true, kind: 'approval_request_created', artifactId: ask.id,
      actionId: 'settings.set', voiceApprovalGuidance: expectedGuidance });
    expect(JSON.parse(await handlers.settings_get!(input))).toMatchObject({ ok: true, value: 1100 });
    expect(content.v.favoriteMachines).toEqual(['keep-neighbor']);
    expect(version).toBe(2);
    expect(JSON.parse(await handlers.approval_request_get!({ artifactId: ask.id }))).not.toHaveProperty('voiceApprovalGuidance');

    // Step 9 read an Ask that the agent had already opened, rather than
    // consuming a receipt for an Action the Voice tool called itself.
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const account = await captureLazyActionAccountContext(serverId);
    const agentAsk = await executeDefaultActionInCapturedAccount(account, 'approval.request.create', {
      actionId: 'settings.set',
      actionArgs: { anchor: 'voiceConversations.silenceMs', value: 1100 },
      createdBy: { surface: 'agent' },
      summary: 'Change Pause before it answers',
    }, { surface: 'agent', authority: 'account_automation', serverId, actionRequestId: 'global-voice-agent-setting-ask' })
      .finally(() => account.dispose());
    expect(agentAsk, JSON.stringify(agentAsk)).toMatchObject({ ok: true, result: { artifactId: expect.any(String) } });
    expect(agentAsk).not.toHaveProperty('voiceApprovalGuidance');
    if (!agentAsk.ok) throw new Error('Expected the agent Action to remain an Ask');
    const { artifactId } = agentAsk.result as { artifactId: string };
    expect(JSON.parse(await handlers.approval_request_get!({ artifactId }))).toMatchObject({
      ok: true, voiceApprovalGuidance: expectedGuidance, request: { status: 'open' },
    });
    expect(version).toBe(2);
  });
  it('pauses an exact Workflow through generic Voice execution and the canonical Account storage owner', async () => {
    const serverId = await home.addHome({ name: 'Workflow Voice Home', serverUrl: 'https://workflow-voice.test', accountId: 'alice', currentAccount: true });
    const features = createRootLayoutFeaturesResponse();
    expect(tryWriteServerEnabledBitInPlace(features, 'workflows', true)).toBe(true);
    answerHomeFeatures(serverId, features);
    const input = { runId: 'run-voice', expectedRevision: 3 };
    let revision = input.expectedRevision;
    home.answer(serverId, 'POST /v3/automations/runs/workflow-storage', { select: operation => {
      expect(operation).toEqual({ operation: 'pause', ...input });
      revision += 1;
      return { body: WorkflowActionOutputSchemasV1['workflow.run.pause'].parse({
        run: createWorkflowRunSummaryFixture({ id: input.runId, ownerAccountId: 'alice', revision, state: 'paused' }),
        intent: 'paused',
      }) };
    } });
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null });
    const result = JSON.parse(await handlers.action_execute!({ actionId: 'workflow.run.pause', input }, { serverId, effectId: 'pause-exact-run' }));
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { run: { id: input.runId, revision: 4, state: 'paused' }, intent: 'paused' } });
    expect(WorkflowActionOutputSchemasV1['workflow.run.pause'].parse(result.result)).toEqual(result.result);
    expect(revision).toBe(4);
    expect(resolveVoiceToolEffectClass('workflow_run_invocations_complete_review')).toBe('mutation');
    expect(handlers.workflow_run_invocations_complete_review).toBeTypeOf('function');
    const reviewParameters = { actionId: 'workflow.run.invocations.complete_review', input: {
      runId: input.runId, invocation: { recordId: 'invocation-1' }, expectedContentRevision: '0', mode: 'use_result',
    } } as const;
    expect(getActionSpec(reviewParameters.actionId).inputSchema.safeParse(reviewParameters.input).success).toBe(true);
    expect(resolveVoiceActionExecution(reviewParameters)).toMatchObject({
      spec: { id: 'workflow.run.invocations.complete_review' },
      toolName: 'workflow_run_invocations_complete_review',
    });
  });
  it('routes workflow.run.invocations.complete_review on Voice through Ask, disabled policy, and explicit waiver', async () => {
    const serverId = await home.addHome({ name: 'Workflow Review Voice Home', serverUrl: 'https://workflow-review-voice.test', accountId: 'alice', currentAccount: true });
    const features = createRootLayoutFeaturesResponse();
    expect(tryWriteServerEnabledBitInPlace(features, 'workflows', true)).toBe(true);
    expect(tryWriteServerEnabledBitInPlace(features, 'voice', true)).toBe(true);
    answerHomeFeatures(serverId, features);

    const runId = 'run-voice-review';
    const rootId = '00000000-0000-4000-8000-000000000000';
    const invocationId = '11111111-1111-4111-8111-111111111111';
    const timestamp = '2026-01-01T00:00:00.000Z';
    const definition = WorkflowDefinitionV1Schema.parse({ version: 1, inputs: [], defaults: {}, blocks: [
      { kind: 'step', id: 'draft', document: { text: 'Draft', references: [], attachments: [] }, input: [],
        result: { kind: 'decision', decisions: ['continue', 'stop'] }, pauseForReview: true },
    ] });
    const run = createWorkflowRunSummaryFixture({ id: runId, ownerAccountId: 'alice', revision: 7, state: 'waiting_for_review' });
    const rootRow = {
      index: WorkflowRunInvocationIndexV1Schema.parse({
        id: rootId, runId, sequence: '0', parentRecordId: null, memberOrdinal: '0',
        attempt: '0', contentRevision: '0', lifecycle: 'running', createdAt: timestamp, updatedAt: timestamp,
      }),
      parentRevision: run.revision,
      contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
        mode: 'plain',
        binding: { v: 1, purpose: 'invocation_progress', accountId: 'alice', runId, recordId: rootId,
          sequence: '0', parentRecordId: null, memberOrdinal: '0', attempt: '0' },
        progress: WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1',
          invocationPath: { blockId: '$root', scope: [] }, blockKind: 'root', attempt: '0', logicalInvocationRecordId: rootId }),
      })),
    };
    const invocationRow = {
      index: WorkflowRunInvocationIndexV1Schema.parse({
        id: invocationId, runId, sequence: '1', parentRecordId: rootId, memberOrdinal: '0',
        attempt: '0', contentRevision: '0', lifecycle: 'waiting_for_review', createdAt: timestamp, updatedAt: timestamp,
      }),
      parentRevision: run.revision,
      contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
        mode: 'plain',
        binding: { v: 1, purpose: 'invocation_progress', accountId: 'alice', runId, recordId: invocationId,
          sequence: '1', parentRecordId: rootId, memberOrdinal: '0', attempt: '0' },
        progress: WorkflowProgressEnvelopeV1Schema.parse({ kind: 'happier.workflow-progress.v1',
          invocationPath: { blockId: 'draft', scope: [] }, blockKind: 'step', attempt: '0', logicalInvocationRecordId: invocationId,
          execution: { kind: 'session', sessionId: 'conversation', localInputId: 'initial-input' },
          result: 'continue', review: { resultSource: { kind: 'execution_input' } } }),
      })),
    };
    const acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain',
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'alice', runId },
      acceptedSnapshot: {
        definition, authoredDefinition: definition, startedBy: 'user', workDepth: 0, metadata: null, frozenChildren: {},
        materializedLeaves: [{ sourceKey: '$root', blockId: 'draft', kind: 'step', selection: {},
          authoredWorkspace: { kind: 'inherit' }, executionTarget: { kind: 'session' } }],
        source: { kind: 'inline' }, inputs: {}, machineId: 'machine-a', executionTarget: { kind: 'session' },
        workspaceTarget: { project: { machineId: 'machine-a', directory: '/repo', checkoutRootPath: '/repo' } },
        origin: { kind: 'direct' }, authorization: { admittedPermissionCeiling: 'safe-yolo', principal: { kind: 'host' } },
      },
    }));
    const recordedOperations: string[] = [];
    home.answer(serverId, 'POST /v3/automations/runs/workflow-storage', { select: rawOperation => {
      const operation = rawOperation as Record<string, unknown>;
      recordedOperations.push(String(operation.operation));
      if (operation.operation === 'get') {
        return { body: { run, keyCensus: { runId, ownerAccountId: 'alice', encryptionMode: 'plain', access: 'edit',
          ownerAccountCurrentness: { mode: 'plain', version: 1, contentKeyFingerprint: null },
          dataEncryptionKey: null, callerDataEncryptionKey: null, visibleTeamId: null, recipients: [] },
          acceptedEnvelope, checkpointEnvelope: null, resultEnvelope: null } };
      }
      if (operation.operation === 'invocations.get') {
        return { body: { invocation: operation.invocationId === rootId ? rootRow : invocationRow } };
      }
      if (operation.operation === 'invocations.complete_review') {
        invocationRow.contentEnvelope = String(operation.contentEnvelope);
        invocationRow.index = { ...invocationRow.index, contentRevision: '1', lifecycle: 'completed' };
        run.revision += 1;
        run.state = 'queued';
        invocationRow.parentRevision = run.revision;
        return { body: { run, invocation: invocationRow, disposition: 'completed' } };
      }
      throw new Error(`Unexpected workflow storage operation: ${String(operation.operation)}`);
    } });

    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null, currentServerId: serverId });
    const input = { runId, invocation: { recordId: invocationId }, expectedContentRevision: '0', mode: 'use_result', value: 'stop' };

    // Default policy on Voice requires approval before mutating held review state.
    const askOutcome = JSON.parse(await handlers.action_execute!(
      { actionId: 'workflow.run.invocations.complete_review', input },
      { serverId, effectId: 'voice-review-ask' },
    ));
    expect(askOutcome, JSON.stringify(askOutcome)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(recordedOperations).toEqual([]);
    expect(ApprovalRequestSchema.parse(JSON.parse(home.artifacts(serverId).readPlainBody(askOutcome.result.artifactId) ?? 'null')))
      .toMatchObject({ status: 'open', actionId: 'workflow.run.invocations.complete_review', requestedSurface: 'voice' });

    // Disabled policy refuses cleanly without touching approvals or workflow storage.
    await home.setActionPolicy(serverId, 'workflow.run.invocations.complete_review', 'voice', 'off');
    const disabledOutcome = JSON.parse(await handlers.workflow_run_invocations_complete_review!(input, {
      serverId, effectId: 'voice-review-disabled',
    }));
    expect(disabledOutcome).toMatchObject({ ok: false, errorCode: 'action_disabled' });
    expect(home.artifacts(serverId).list()).toHaveLength(1);
    expect(recordedOperations).toEqual([]);

    // Explicit waiver permits Voice to complete the held review through the direct tool handler.
    await home.setActionPolicy(serverId, 'workflow.run.invocations.complete_review', 'voice', 'allowed');
    const allowedOutcome = JSON.parse(await handlers.workflow_run_invocations_complete_review!(input, {
      serverId, effectId: 'voice-review-allowed',
    }));
    expect(allowedOutcome, JSON.stringify(allowedOutcome)).toMatchObject({
      ok: true, disposition: 'completed', invocation: { id: invocationId, lifecycle: 'completed', contentRevision: '1' },
    });
    expect(recordedOperations).toContain('invocations.complete_review');
  });
  it('projects the safe target-preview and existing notice Artifact read/write Actions into Voice', () => {
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null });
    for (const [actionId, effect] of [
      ['session.targets.resolve', 'read_only'], ['artifact.get', 'read_only'], ['artifact.update', 'mutation'],
    ] as const) {
      const tool = actionId.replaceAll('.', '_');
      expect(handlers[tool], actionId).toBeTypeOf('function');
      expect(resolveVoiceToolEffectClass(tool)).toBe(effect);
    }
  });
  it('inspects targets through the real Voice front door and publishes the canonical preview DTO', async () => {
    const serverId = await home.addHome({ name: 'Target Voice Home', serverUrl: 'https://target-preview-voice.test', accountId: 'alice', currentAccount: true });
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => 'current-session' });
    const input = { actionId: 'session.message.send', target: { selector: 'self' } };
    const outcome = JSON.parse(await handlers.action_execute!({ actionId: 'session.targets.resolve', input }, { serverId }));
    expect(outcome, JSON.stringify(outcome)).toMatchObject({ ok: true });
    expect(SessionTargetPreviewV1Schema.parse(outcome.result)).toEqual({ coverage: 'complete',
      addresses: [{ serverId, sessionId: 'current-session' }], error: null });
  });
  it('tells Voice a check failed, so Approve means approving anyway, when it reads a request held after a failed check', async () => {
    const serverId = await home.addHome({ name: 'Failed check Voice Home', serverUrl: 'https://voice-failed-check.test',
      accountId: 'alice', currentAccount: true });
    const { createApprovalChecksSceneFixture } = await import('@/dev/testkit/fixtures/approvalAutomaticChecksFixtures');
    const { createPlainArtifactHttpFixture } = await import('@/dev/testkit/harness/artifactStoreBoundary');
    const { buildApprovalRequestArtifactHeaderV1 } = await import('@happier-dev/protocol/approvals/approvalArtifactHeaderV1');
    const { approval } = createApprovalChecksSceneFixture('aoverride', { serverId, accountId: 'alice', nowMs: Date.now() });
    const artifactId = 'held-after-failed-check';
    // The approval owner published the failed check on the request; it reaches this client across the Home boundary.
    home.artifacts(serverId).replaceStoredRow(createPlainArtifactHttpFixture({ id: artifactId,
      header: buildApprovalRequestArtifactHeaderV1(approval), title: approval.summary ?? '', body: JSON.stringify(approval),
      headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1, isDecrypted: true }, 'alice'));
    const { storage } = await import('@/sync/domains/state/storage');
    const voice = storage.getState().settings.voice;
    storage.getState().applySettingsLocal({ voice: { ...voice, privacy: { ...voice.privacy, sharePermissionRequests: true } } });
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const { createVoiceRunActionReverseHandler } = await import('@/voice/agent/voiceRunActionReverseHandler');
    const { DaemonVoiceAgentClient } = await import('@/voice/agent/daemonVoiceAgentClient');
    const mountedAccount = await captureLazyActionAccountContext(serverId);
    try {
      const handle: import('@/voice/agent/types').VoiceAgentHandle = {
        client: new DaemonVoiceAgentClient(mountedAccount.accountLifetime.scope),
        accountLifetime: mountedAccount.accountLifetime, voiceAgentId: 'voice-run', rpcSessionId: 'voice-session',
        backend: 'daemon', transcriptEpoch: 0, metadataSessionId: null, agentBackendId: 'codex',
        actionInvocation: { caller: { kind: 'host' }, surface: 'voice', authority: 'present_user' },
        toolTurnContext: {},
      };
      const read = await createVoiceRunActionReverseHandler(handle, 'voice-control')({ v: 1, actionId: 'approval.request.get',
        input: { artifactId },
        voiceRun: { runId: handle.voiceAgentId, sessionId: handle.rpcSessionId,
          occurrenceId: 'voice-occurrence', turnId: 'voice-turn', actionRequestId: 'voice-read-held-request' },
      }, { signal: new AbortController().signal });
      // The provider-bound result carries the same decision the approval page shows ("A check failed. Approve anyway?"),
      // and nothing of the check's own results.
      expect(read.execution, JSON.stringify(read)).toMatchObject({ ok: true,
        result: { artifactId, request: { status: 'open', automaticChecksDecision: 'override' } } });
      expect(JSON.stringify(read)).not.toContain(approval.automaticChecks!.results[0]!.reason!);
      expect(JSON.stringify(read)).not.toContain(approval.automaticChecks!.results[0]!.runId);
    } finally {
      mountedAccount.dispose();
      storage.getState().applySettingsLocal({ voice });
    }
  });
  it('shares the active local Voice conversation ledger through createVoiceRunActionReverseHandler: read out, yes next turn, approved', async () => {
    const serverId = await home.addHome({ name: 'Local Reverse Ledger Home', serverUrl: 'https://local-reverse-ledger.test', accountId: 'alice', currentAccount: true });
    const artifacts = createArtifactActionsClient({ serverId, accountId: 'alice' });
    const created = await artifacts.createArtifact({ header: { kind: 'markdown', title: 'Reverse Ledger Fixture' }, body: 'Fixture' });
    if (!('ok' in created) || !created.ok) throw new Error(`Expected fixture: ${JSON.stringify(created)}`);
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const { createVoiceRunActionReverseHandler } = await import('@/voice/agent/voiceRunActionReverseHandler');
    const { DaemonVoiceAgentClient } = await import('@/voice/agent/daemonVoiceAgentClient');
    const { beginLocalVoiceSpokenDecisionLedger } = await import('@/sync/ops/actions/voiceActionApprovalAuthority');
    const mountedAccount = await captureLazyActionAccountContext(serverId);
    const localConv = beginLocalVoiceSpokenDecisionLedger();
    try {
      const handle: import('@/voice/agent/types').VoiceAgentHandle = {
        client: new DaemonVoiceAgentClient(mountedAccount.accountLifetime.scope),
        accountLifetime: mountedAccount.accountLifetime, voiceAgentId: 'voice-run-local', rpcSessionId: 'voice-session-local',
        backend: 'daemon', transcriptEpoch: 0, metadataSessionId: null, agentBackendId: 'codex',
        actionInvocation: { caller: { kind: 'host' }, surface: 'voice', authority: 'present_user' },
        toolTurnContext: {},
      };
      const receive = createVoiceRunActionReverseHandler(handle, 'voice-control');
      // Create an open approval request (e.g. from Voice/Agent) before observing it through the reverse handler.
      const seedHandlers = createVoiceToolHandlers({ resolveSessionId: () => null });
      const pending = JSON.parse(await seedHandlers.action_execute!({
        actionId: 'artifact.update',
        input: {
          artifactId: created.value.artifactId,
          expectedRevision: created.value.revision,
          header: { kind: 'markdown', title: 'Updated via Voice Reverse Handler' },
          body: 'Updated body',
        },
      }, { serverId, effectId: 'reverse-ledger-seed' }));
      expect(pending, JSON.stringify(pending)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
      const artifactId = pending.result.artifactId as string;

      // Turn 1: reverse handler reads the open approval request (observes it on the shared local conversation ledger).
      const turn1 = localConv.ledger.beginPersonTurn();
      handle.toolTurnContext!.current = { turnOrigin: 'person', personTurnSeq: turn1 };
      const read = await receive({
        v: 1,
        actionId: 'approval.request.get',
        input: { artifactId },
        voiceRun: { runId: handle.voiceAgentId, sessionId: handle.rpcSessionId, occurrenceId: 'occ-1', turnId: 'turn-1', actionRequestId: 'req-read' },
      }, { signal: new AbortController().signal });
      expect(read.execution, JSON.stringify(read)).toMatchObject({ ok: true, result: { artifactId, request: { status: 'open' } } });

      // Same-turn decide via reverse handler is refused.
      const sameTurn = await receive({
        v: 1,
        actionId: 'approval.request.decide',
        input: { artifactId, decision: 'approve' },
        voiceRun: { runId: handle.voiceAgentId, sessionId: handle.rpcSessionId, occurrenceId: 'occ-1', turnId: 'turn-1', actionRequestId: 'req-same-turn' },
      }, { signal: new AbortController().signal });
      expect(sameTurn.execution, JSON.stringify(sameTurn)).toMatchObject({ ok: false, errorCode: 'spoken_decision_required' });

      // Spoken read-out finishes on the shared local conversation ledger, then person says yes in turn 2.
      localConv.ledger.markReadoutBegun(localConv.ledger.snapshotPendingReadout());
      const turn2 = localConv.ledger.beginPersonTurn();
      handle.toolTurnContext!.current = { turnOrigin: 'person', personTurnSeq: turn2 };
      const approved = await receive({
        v: 1,
        actionId: 'approval.request.decide',
        input: { artifactId, decision: 'approve' },
        voiceRun: { runId: handle.voiceAgentId, sessionId: handle.rpcSessionId, occurrenceId: 'occ-1', turnId: 'turn-2', actionRequestId: 'req-approve' },
      }, { signal: new AbortController().signal });
      expect(approved.execution, JSON.stringify(approved)).toMatchObject({ ok: true, result: { status: 'executed' } });
    } finally {
      localConv.dispose();
      mountedAccount.dispose();
    }
  });
  it('reads and dismisses an owned notice through Voice and the existing approved Artifact CAS writer', async () => {
    const serverId = await home.addHome({ name: 'Notice Voice Home', serverUrl: 'https://notice-voice.test', accountId: 'alice', currentAccount: true });
    const artifacts = createArtifactActionsClient({ serverId, accountId: 'alice' });
    const created = await artifacts.createArtifact({ header: { kind: 'markdown', title: 'Notice fixture' }, body: 'Fixture' });
    if (!('ok' in created) || !created.ok) throw new Error(`Expected fixture: ${JSON.stringify(created)}`);
    const stored = home.artifacts(serverId).read(created.value.artifactId);
    if (!stored) throw new Error('Expected stored fixture');
    const content = AccountNoticeArtifactBodyV1Schema.parse({ v: 1, source: { kind: 'plugin', pluginId: 'acme.review', itemId: 'review-42' },
      type: 'update', resolved: false, body: 'Review updated' });
    const header = AccountNoticeArtifactHeaderV1Schema.parse({ ...content, kind: 'account_notice.v1', status: 'open', title: 'Review updated' });
    const body = JSON.stringify(content);
    // A notice written by its producer arrives across the existing Home persistence boundary.
    home.artifacts(serverId).replaceStoredRow({ ...stored, kind: undefined,
      header: encodePlainArtifactStoredContent(header), body: encodePlainArtifactStoredContent({ body }) });
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null });
    const read = JSON.parse(await handlers.action_execute!({ actionId: 'artifact.get', input: { artifactId: stored.id } }, { serverId }));
    expect(read, JSON.stringify(read)).toMatchObject({ ok: true });
    const current = ArtifactActionOutputSchemasV1['artifact.get'].parse(read.result).artifact;
    expect(current).toMatchObject({ ownerAccountId: 'alice', header: { status: 'open' } });
    if (!current) throw new Error('Expected owned notice');
    const input = { artifactId: stored.id, expectedRevision: current.revision,
      header: { ...current.header, status: 'dismissed' }, body: current.body };
    const pending = JSON.parse(await handlers.action_execute!({ actionId: 'artifact.update', input }, { serverId, effectId: 'dismiss-notice' }));
    expect(pending, JSON.stringify(pending)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    const ask = home.artifacts(serverId).read(pending.result.artifactId);
    if (!ask) throw new Error('Expected notice update Ask');
    expect(ApprovalRequestSchema.parse(JSON.parse(home.artifacts(serverId).readPlainBody(ask.id) ?? 'null')))
      .toMatchObject({ status: 'open', actionId: 'artifact.update', requestedSurface: 'voice', approval: { flow: 'deferred' } });
    expect(home.artifacts(serverId).read(stored.id)?.headerVersion).toBe(current.revision.headerVersion);
    const result = await createDefaultActionExecutor().execute('approval.request.decide', {
      artifactId: ask.id, decision: 'approve',
    }, { surface: 'ui', serverId, authority: 'present_user', actionCaller: { kind: 'host' } });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { status: 'executed',
      execution: { ok: true, result: { artifactId: stored.id } } } });
    const dismissed = JSON.parse(await handlers.action_execute!({ actionId: 'artifact.get', input: { artifactId: stored.id } }, { serverId }));
    expect(ArtifactActionOutputSchemasV1['artifact.get'].parse(dismissed.result).artifact)
      .toMatchObject({ header: { status: 'dismissed', source: content.source }, body });
  });
  it('reads an admitted Doc and publishes exact reviewed Voice comments and proposals through the existing approval and C3 owners', async () => {
    const serverUrl = 'https://doc-voice.test';
    const serverId = await home.addHome({ name: 'Doc Voice Home', serverUrl, accountId: 'alice', currentAccount: true });
    const artifacts = createArtifactActionsClient({ serverId, accountId: 'alice' });
    const source = 'Private first passage.\n\nPrivate second passage.';
    const created = await artifacts.createArtifact({ header: { kind: 'markdown', title: 'Voice notes' }, body: source });
    if (!('ok' in created) || !created.ok) throw new Error(`Expected source Doc: ${JSON.stringify(created)}`);
    const ref = { kind: 'doc' as const, artifactId: created.value.artifactId, serverId };
    const network = answerDiscussionThreadForTests(home, serverId, { loseCreate: false, loseFirstRejoin: false });
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null });
    expect(handlers.doc_read).toBeTypeOf('function');
    expect(resolveVoiceToolEffectClass('doc_read')).toBe('read_only');
    const read = JSON.parse(await handlers.action_execute!({ actionId: 'doc.read', input: { ref } }, { serverId }));
    expect(read, JSON.stringify(read)).toMatchObject({ ok: true });
    const admitted = DocReadResultV1Schema.parse(read.result);
    expect(admitted).toMatchObject({ ref, artifact: { body: source, revision: created.value.revision }, openCommentCount: 0 });
    const target = captureDocPassageV1({ ref, revision: admitted.artifact.revision, source,
      range: { start: source.lastIndexOf('Private'), end: source.length } });
    await home.requireActionApproval(serverId, ['doc.comment.reply', 'doc.edit.propose'], 'voice');
    const requests = [
      { actionId: 'doc.comment.reply', input: { target, localId: 'voice-comment', content: { v: 1,
        parts: [{ t: 'text', text: 'Please clarify the second passage.' }] } } },
      { actionId: 'doc.edit.propose', input: { target, discussionRef: { serverId, discussionId: 'committed-thread' },
        localId: 'voice-proposal', baseRevision: target.revision, before: target.quote,
        after: 'A clearer second passage.', reason: 'Make the exact passage explicit.' } },
    ] as const;
    const executor = createDefaultActionExecutor();
    for (const { actionId, input } of requests) {
      expect(resolveVoiceActionExecution({ actionId, input })?.input).toEqual(input);
      expect(resolveVoiceToolEffectClass(actionId.replaceAll('.', '_'))).toBe('mutation');
      const before = network.messages.length;
      const pending = JSON.parse(await handlers.action_execute!({ actionId, input }, { serverId, effectId: input.localId }));
      expect(pending, JSON.stringify(pending)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
      expect(JSON.stringify(pending)).not.toContain(target.quote);
      expect(network.messages).toHaveLength(before);
      const request = ApprovalRequestSchema.parse(JSON.parse(home.artifacts(serverId).readPlainBody(pending.result.artifactId) ?? 'null'));
      expect(request).toMatchObject({ actionId, actionArgs: input, status: 'open', requestedSurface: 'voice',
        preview: { actionId, actionArgs: input }, executionOriginV1: { surface: 'voice', authority: resolveInvocationAuthority({
          credential: 'account', surface: 'voice', actionId, voiceCanApproveRequests: settingsDefaults.voice.canApproveRequests,
        }) } });
      const presentation = describeApprovalActionFields(request);
      expect(presentation.unrepresentable).toBeNull();
      expect(presentation.rows).toEqual(expect.arrayContaining([expect.objectContaining({ path: 'target', value: JSON.stringify(target) })]));
      if (actionId === 'doc.edit.propose') for (const field of ['before', 'after', 'reason'] as const) {
        expect(presentation.rows).toEqual(expect.arrayContaining([expect.objectContaining({ path: field, value: input[field] })]));
      }
      const decided = await executor.execute('approval.request.decide', { artifactId: pending.result.artifactId, decision: 'approve' }, {
        surface: 'ui', serverId, authority: 'present_user', actionCaller: { kind: 'host' },
      });
      expect(decided, JSON.stringify(decided)).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true } } });
      expect(network.messages).toHaveLength(before + 1);
    }
    expect(network.messages[0]?.content).toEqual({ t: 'plain', v: { kind: 'doc_passage_comment', passage: target, content: requests[0].input.content } });
    expect(network.messages[1]?.content).toEqual({ t: 'plain', v: { kind: 'doc_edit_proposal', proposal: {
      target, baseRevision: target.revision, before: target.quote, after: requests[1].input.after, reason: requests[1].input.reason,
    } } });
    const canceledInput = { ...requests[0].input, localId: 'voice-canceled-comment' };
    const pending = JSON.parse(await handlers.action_execute!({ actionId: 'doc.comment.reply', input: canceledInput }, {
      serverId, effectId: canceledInput.localId,
    }));
    expect(pending, JSON.stringify(pending)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(await executor.execute('approval.request.decide', { artifactId: pending.result.artifactId, decision: 'cancel' }, {
      surface: 'ui', serverId, authority: 'present_user', actionCaller: { kind: 'host' },
    })).toMatchObject({ ok: true, result: { status: 'canceled' } });
    expect(network.messages).toHaveLength(2);
    expect(home.artifacts(serverId).readPlainBody(ref.artifactId)).toContain(source);
  });
  it('keeps refused, canceled and person-only Doc Voice calls free of source previews or effects', async () => {
    const serverId = await home.addHome({ name: 'Refused Doc Home', serverUrl: 'https://doc-voice-refusal.test', accountId: 'alice', currentAccount: true });
    const ref = { kind: 'doc' as const, artifactId: 'unavailable-doc', serverId };
    const target = { ref, revision: { headerVersion: 1, bodyVersion: 1 }, range: { start: 0, end: 13 }, quote: 'Private quote' };
    const input = { target, localId: 'must-not-post', content: { v: 1, parts: [{ t: 'text', text: 'Private comment' }] } };
    home.answer(serverId, `/v1/artifacts/${ref.artifactId}`, { status: 403, body: { error: 'artifact_access_forbidden' } });
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null });
    expect(handlers.doc_read).toBeTypeOf('function');
    const refused = await handlers.action_execute!({ actionId: 'doc.read', input: { ref } }, { serverId });
    expect(JSON.parse(refused), refused).toMatchObject({ ok: false });
    expect(refused).not.toContain(target.quote);
    const before = home.requests.length;
    const canceled = new AbortController();
    canceled.abort();
    expect(JSON.parse(await handlers.doc_read!({ ref }, { serverId, signal: canceled.signal })))
      .toMatchObject({ ok: false, errorCode: 'tool_cancelled' });
    expect(home.requests).toHaveLength(before);
    const foreign = JSON.parse(await handlers.action_execute!({ actionId: 'doc.read', input: { ref: { ...ref, serverId: 'foreign-home' } } }, { serverId }));
    expect(foreign).toMatchObject({ ok: false, errorCode: 'server_target_mismatch' });
    for (const parameters of [
      { actionId: 'doc.comment.reply', input: { ...input, bypassApprovals: true, authority: 'present_user' } },
      { actionId: 'doc.edit.propose', input: { target, localId: 'invalid-basis', discussionRef: { serverId, discussionId: 'thread' },
        baseRevision: { headerVersion: 1, bodyVersion: 2 }, before: target.quote, after: 'Replacement', reason: 'Reason' } },
      { actionId: 'doc.edit.accept', input: { proposalRef: { kind: 'discussion', discussion: { serverId, discussionId: 'thread' }, messageId: 'proposal' },
        expectedRevision: target.revision } },
      { actionId: 'doc.edit.decline', input: { proposalRef: { kind: 'discussion', discussion: { serverId, discussionId: 'thread' }, messageId: 'proposal' } } },
    ]) {
      const result = await handlers.action_execute!(parameters, { serverId, effectId: 'must-not-create-preview' });
      expect(JSON.parse(result), result).toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
      expect(result).not.toContain(target.quote);
    }
    expect(handlers.doc_edit_accept).toBeUndefined();
    expect(handlers.doc_edit_decline).toBeUndefined();
    expect(home.requestsFor(`/v1/artifacts/${ref.artifactId}`)).toHaveLength(1);
    expect(home.requestsFor('/v1/discussions')).toEqual([]);
    expect(home.artifacts(serverId).list()).toEqual([]);
  });
  it.each([
    ['follow.get', { receiver: { kind: 'account' }, source: { kind: 'session', sessionId: 'exact-source' } }],
    ['follow.set', { receiver: { kind: 'session', sessionId: { selector: 'self' } }, source: { kind: 'session', sessionId: 'exact-source' }, policy: { preset: 'important' } }],
    ['follow.remove', { receiver: { kind: 'account' }, source: { kind: 'session', sessionId: 'exact-source' } }],
    ['follow.list', { direction: 'following', receiver: { kind: 'account' } }],
    ['follow.preview', { receiver: { kind: 'account' }, filter: {
      show: ['sessions'], startedBy: ['you'], scope: 'all_accessible', attention: 'any',
      homeServerIds: ['home'], audiences: { include: [], exclude: [] }, tagIds: { include: [], exclude: [] }, source: 'all',
    } }],
    ['follow.preferences.get', {}],
    ['follow.preferences.set', { assigned: true, direct: false, team: false, group: false }],
    ['session.message.reply', { sessionId: { selector: 'self' }, requestLocalId: 'original-input', reply: { kind: 'pass' } }],
    ['session.handoff', { sessionId: 'exact-session', targetMachineId: 'exact-machine', stateTransfer: 'existing', workspaceAction: { kind: 'none' } }],
    ['session.update.post', { summary: 'A persisted update' }],
    ['inbox.get', {}],
    ['inbox.mark_all_read', { targets: [] }],
    ['workflow.trigger.list', { lifetimeSession: { sessionId: 'exact-session' } }],
    ['workflow.trigger.list', { workflow: 'builtin:review-and-converge' }],
    ['workflow.run.list', { targetSessionId: 'exact-session' }],
    ['session.read_state.set', { sessionId: 'exact-session', state: 'read' }],
    ['session.attention.set', { sessionIds: ['exact-session'], standing: false }],
    ['session.manager.set', { sessionId: 'exact-worker', managerSessionId: 'exact-manager', expectedManagerSessionId: null }],
  ] as const)('resolves generic Voice execution of %s without changing its exact operands', (actionId, input) => {
    const resolved = resolveVoiceActionExecution({ actionId, input });
    expect(resolved?.spec.id).toBe(actionId);
    expect(resolved?.input).toEqual(input);
    expect(resolved?.toolName).toBe(actionId.replaceAll('.', '_'));
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null });
    expect(handlers[actionId.replaceAll('.', '_')]).toBeTypeOf('function');
  });
  it.each([
    { managerSessionId: 'exact-manager', expectedManagerSessionId: null },
    { managerSessionId: null, expectedManagerSessionId: 'exact-manager' },
  ])('retains manager Voice operands and approval before attachment changes ($managerSessionId)', async operands => {
    const serverUrl = 'https://manager-voice.test';
    const serverId = await home.addHome({ name: 'Manager Home', serverUrl, accountId: 'account-a', currentAccount: true });
    const connection = await restoreServerAccountForTest({ serverUrl, accountId: 'account-a',
      credentials: { token: createAccountTokenForTests('account-a', { currentAccount: true }) },
      request: (url, init) => home.request(url, init) });
    try {
      await home.requireActionApproval(serverId, 'session.manager.set', 'voice');
      const handlers = createVoiceToolHandlers({ resolveSessionId: () => null });
      expect(resolveVoiceToolEffectClass('session_manager_set')).toBe('mutation');
      const input = { sessionId: 'exact-worker', ...operands };
      const result = JSON.parse(await handlers.action_execute!({ actionId: 'session.manager.set', input }, {
        serverId, effectId: operands.managerSessionId === null ? 'voice-manager-detach' : 'voice-manager-attach',
      }));
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
      const approvals = home.artifacts(serverId).list().map(row => ApprovalRequestSchema.parse(
        JSON.parse(home.artifacts(serverId).readPlainBody(row.id) ?? 'null'),
      ));
      expect(approvals).toEqual([expect.objectContaining({ actionId: 'session.manager.set', actionArgs: input, status: 'open' })]);
      expect(home.requests.filter(request => request.path === '/v1/sessions/exact-worker/manager')).toEqual([]);
    } finally {
      await connection.dispose();
      installHomeGovernanceBoundaries(home);
    }
  });
  it.each(['session.read_state.set', 'session.attention.set'] as const)(
    'dispatches %s from Voice with private Account authority and exact Home', async actionId => {
      const serverUrl = 'https://attention-voice.test';
      const serverId = await home.addHome({ name: 'Attention Home', serverUrl, accountId: 'account-a', currentAccount: true });
      const path = actionId === 'session.read_state.set'
        ? '/v2/sessions/exact-session/read-state'
        : '/v2/session-organization/batch';
      const input = actionId === 'session.read_state.set'
        ? { sessionId: 'exact-session', state: 'read' } : { sessionIds: ['exact-session'], standing: false };
      const wireBody = actionId === 'session.read_state.set'
        ? { state: 'read' } : { sessionIds: ['exact-session'], op: { kind: 'attentionStanding', request: { standing: false } } };
      home.answer(serverId, `POST ${path}`, { body: actionId === 'session.read_state.set'
        ? { success: true, state: 'read', lastViewedSessionSeq: 7, didChange: true }
        : { results: [{ sessionId: 'exact-session', ok: true, result: { standing: { sessionId: 'exact-session', standing: false, updatedAt: 10 } } }] } });
      const connection = await restoreServerAccountForTest({ serverUrl, accountId: 'account-a',
        credentials: { token: createAccountTokenForTests('account-a', { currentAccount: true }) },
        request: (url, init) => home.request(url, init) });
      try {
        const handlers = createVoiceToolHandlers({ resolveSessionId: () => null });
        const handler = handlers.action_execute;
        expect(handler).toBeTypeOf('function');
        const result = JSON.parse(await handler!({ actionId, input }, { serverId }));
        expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
        const request = home.requests.find(request => request.path === path);
        expect(request).toMatchObject({ serverId, input: wireBody, token: connection.credentials.token });
        expect(getActionSpec(actionId).requiredAuthority).toBe('account_automation');
      } finally {
        await connection.dispose();
        installHomeGovernanceBoundaries(home);
      }
    });
  it('routes Workflow start Voice input through the canonical Action schema and mutation custody', async () => {
    const serverId = await home.addHome({ name: 'Workflow Home', serverUrl: 'https://workflow-voice.test', accountId: 'account-a', currentAccount: true });
    const handlers = createVoiceToolHandlers({ resolveSessionId: () => null });
    const handler = handlers.workflow_run_start;
    expect(handler).toBeTypeOf('function');
    expect(resolveVoiceToolEffectClass('workflow_run_start')).toBe('mutation');
    expect(JSON.parse(await handler!({ runId: 'not-a-uuid', source: {} }, { effectId: 'voice-workflow-start', serverId })))
      .toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
  });
  it.each(['localServices_actions_copyUrl'] as const)(
    'does not advertise %s when the permission receipt has no answering clipboard or navigation client', toolName => {
      const handlers = createVoiceToolHandlers({ resolveSessionId: () => null });
      expect(handlers[toolName]).toBeUndefined();
    });
  it.each(['localServices_launcher_start', 'localServices_actions_stopManaged', 'localServices_actions_openPreview'] as const)(
    'routes %s through the actual Action input boundary and retains mutation custody classification', async toolName => {
      // The front door captures an actual signed-in Home before dispatch.
      // Seed its credential/network boundaries, not an internal executor.
      const serverId = await home.addHome({ name: 'Service Home', serverUrl: 'https://service-home.test', accountId: 'account-a', currentAccount: true });
      const handlers = createVoiceToolHandlers({ resolveSessionId: () => null });
      const handler = handlers[toolName];
      expect(handler).toBeTypeOf('function');
      expect(resolveVoiceToolEffectClass(toolName)).toBe('mutation');
      // No internal Action executor replacement: invalid semantic input must
      // settle before a Machine effect can occur, even without a selected Session.
      expect(JSON.parse(await handler!({}, { effectId: 'voice-service-effect', serverId })))
        .toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
    });
  it('composes current contributed Actions into the existing action.spec tools', async () => {
    const contributedAction: ActionDefinitionV1 = {
      kindVersion: 1,
      id: formatQualifiedPluginActionId({ pluginId: 'acme.triage', localId: 'file-ticket' }),
      title: 'File ticket',
      description: 'Files a ticket for the selected issue.',
      safety: 'safe',
      approval: { result: 'none' },
      placements: [],
      slash: null,
      bindings: null,
      examples: null,
      surfaces: {
        ui: false,
        voice: true,
        agent: false,
        mcp: false,
        cli: false,
        rpc: false,
        api: false,
        plugin: false,
      },
      inputHints: null,
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    };
    const handlers = createVoiceToolHandlers({
      resolveSessionId: () => null,
      currentUiContext: {
        readCurrentUiContext: () => null,
        resolveCurrentUiCommand: () => null,
        subscribe: () => () => undefined,
        listCurrentContributedActionDefinitions: () => [contributedAction],
      },
    });
    const searchToolName = getActionSpec('action.spec.search').bindings?.voiceClientToolName;
    if (!searchToolName) throw new Error('missing action.spec.search Voice binding');

    const result = JSON.parse(await handlers[searchToolName]!({ query: 'file ticket' }));

    expect(result.ok, JSON.stringify(result)).toBe(true);
    expect(result.actionSpecs).toContainEqual(expect.objectContaining({
      id: contributedAction.id,
      title: contributedAction.title,
    }));
  });

  it('reads one privacy policy per bulk Voice tool projection and reflects the next privacy change', async () => {
    const { readVoicePrivacySettings } = await import('@/sync/domains/settings/readVoicePrivacySettings');
    const { resolveEnabledVoiceToolActionSpecsFromState } = await import('./resolveDisabledVoiceActionIds');
    let privacyReads = 0;
    const project = (currentUiContextMode: 'on_demand' | 'off') => {
      const settings = { ...settingsDefaults, experiments: true,
        featureToggles: { ...settingsDefaults.featureToggles, voice: true },
        voice: { ...settingsDefaults.voice,
          get privacy() {
            privacyReads++;
            return { ...settingsDefaults.voice.privacy, currentUiContextMode };
          },
        },
      };
      privacyReads = 0;
      readVoicePrivacySettings(settings);
      const readsPerPolicy = privacyReads;
      expect(readsPerPolicy).toBeGreaterThan(0);
      privacyReads = 0;

      const specs = resolveEnabledVoiceToolActionSpecsFromState({ settings });
      expect(privacyReads).toBe(readsPerPolicy);
      return specs.map(spec => spec.id);
    };

    expect(project('on_demand')).toContain('ui.current_context.read');
    expect(project('off')).not.toContain('ui.current_context.read');
  });
});
