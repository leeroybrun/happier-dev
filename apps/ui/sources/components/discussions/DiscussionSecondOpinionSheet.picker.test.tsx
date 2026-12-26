import * as React from 'react';
import { t } from '@/text';
import { act } from 'react-test-renderer';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { DiscussionSecondOpinionPreviewV1Schema } from '@happier-dev/protocol/discussions/secondOpinion';
import { DiscussionCreateRequestV1Schema } from '@happier-dev/protocol/discussions/api';
import { ExternalActionExecutionAuthorizationRequestV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { createDeferred, createMachineFixture, renderScreen, standardCleanup } from '@/dev/testkit';
import { createPlainSessionByIdResponseFixture, createSessionAccessFixture, createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createSessionListQuerySourceHarness, type SessionListQuerySourceHarness } from '@/dev/testkit/harness/sessionListQuerySourceHarness';
import { setRuntimeFetch } from '@/utils/system/runtimeFetch';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { createMachineReadBatchResponseFixture, createPlainSharedMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { servedMachineActionRelayInstallationPublicKey } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { answerDiscussionThreadForTests, waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { publishMachineActivityForTest } from '@/dev/testkit/harness/machinePresence';
import { ListOptionPressable } from '@/components/ui/lists/listOptionSetPosition';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { AppPaneProvider } from '@/components/appShell/panes/AppPaneProvider';
import { DetailsStartSheetHost } from '@/components/appShell/panes/panePresentation';
import { useAppPaneScope, type AppPaneScopeApi } from '@/components/appShell/panes/hooks/useAppPaneScope';
import { createSessionPaneScopeId } from '@/components/sessions/panes/sessionPaneScopeId';
import type { DetailsSurfaceRenderInputV1 } from '@/components/appShell/panes/details/surfaces';
import { SessionDiscussionSourceLinksProvider, DiscussionSourceMarkers } from './SessionDiscussionSourceLinks';
import { publishMountedDiscussionChanges } from '@/sync/domains/discussions/discussionChangeWatch';

vi.mock('socket.io-client', async (importOriginal) => (
  await import('@/dev/testkit/harness/serverAccountConnectionHarness')
).createSocketIoClientBoundary(importOriginal));
vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock({
  renderCustomModals: true, confirmResult: true,
}).module);
vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock({
  Dimensions: { get: () => ({ width: 1440, height: 1000, scale: 1, fontScale: 1 }), addEventListener: () => ({ remove() {} }) },
}));

const { Modal, ModalProvider } = await import('@/modal');
const { WorkflowProjectTargetControl } = await import('@/components/workflows/editor/WorkflowProjectTargetControl');
const { SessionPlacementChips } = await import('@/components/sessions/new/placement/SessionPlacementChips');
const { TokenStorage } = await import('@/auth/storage/tokenStorage');
const { SessionServerStartDraftRecipeEditor } = await import('@/components/sessions/new/SessionServerStartDraftRecipeEditor');
const { storage } = await import('@/sync/domains/state/storageStore');
const { primeServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
const { SessionServerStartSpawnDraftV1Schema } = await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2');
// Load the real pane harness before the timed behavior checks; its first import
// prepares every Session detail renderer, independently of opening this sheet.
const { useOpenDiscussionSecondOpinion } = await import('./useOpenDiscussionSecondOpinion');
const { createSessionDetailsSurfaceRenderers } = await import('@/components/sessions/panes/surfaces/sessionDetailsSurfaceRenderers');
const { createDetailsSurfaceDescriptor } = await import('@/components/appShell/panes/details/surfaces');
let boundary: SessionListQuerySourceHarness;
let sourcePane: AppPaneScopeApi;
function SourcePaneProbe(props: { scopeId: string }) {
  sourcePane = useAppPaneScope(props.scopeId);
  return null;
}
const workflowHomeId = 'srv_review_discussion_home';
async function setUpBoundary(options?: Parameters<typeof createSessionListQuerySourceHarness>[0]) {
  const harness = await createSessionListQuerySourceHarness(options);
  onTestFinished(() => harness.dispose());
  boundary = harness;
}
afterEach(async () => { await act(async () => Modal.hideAll()); await standardCleanup(); });

async function expectDiagnostic(screen: Awaited<ReturnType<typeof renderScreen>>, state: 'failed' | 'pending', code: string) {
  const prefix = `second-opinion.${state}`;
  await vi.waitFor(() => expect(screen.findByTestId(`${prefix}-details-toggle`)).not.toBeNull());
  await screen.pressByTestIdAsync(`${prefix}-details-toggle`);
  expect(screen.findByTestId(`${prefix}-details-code`)).not.toBeNull();
  expect(screen.getTextContent()).toContain(code);
}

function setSharing(serverId: string, enabled: boolean, workflowHomeId?: string) {
  const features = createRootLayoutFeaturesResponse({ features: { sharing: { session: { enabled } },
    sessions: { enabled: true, filteredListing: { enabled: true }, conversations: { enabled: true } },
    encryption: { plaintextStorage: { enabled: true } }, ...(workflowHomeId ? {
      workflows: { enabled: true }, machines: { enabled: true, accessClassRead: { enabled: true } },
    } : {}) }, ...(workflowHomeId ? { capabilities: { serverIdentity: { serverIdentityId: workflowHomeId } } } : {}) });
  boundary.http.answer(serverId, '/v1/features', { body: features });
  boundary.http.answer(serverId, '/v1/features/authenticated', { body: features });
  primeServerFeaturesSnapshot({ serverId, snapshot: { status: 'ready', features } });
}

async function mount(options: { sharingEnabled?: boolean; intent?: 'second_opinion' | 'discuss'; pane?: boolean; sheet?: boolean; longList?: boolean;
  sourceText?: string; directory?: string; resultAndMarkers?: boolean; approvalReview?: boolean; suggestion?: 'pending'; machines?: Readonly<Record<string, 'on' | 'off'>>; sharedWorkflow?: boolean } = {}) {
  await setUpBoundary(options.sharedWorkflow ? { secondaryServerIdentityId: workflowHomeId } : undefined);
  const serverId = boundary.serverIds[1]!;
  const sourceText = options.sourceText ?? 'The source answer.';
  setSharing(serverId, options.sharingEnabled ?? true, options.sharedWorkflow ? workflowHomeId : undefined);
  const sessionIds = ['source-session', 'reviewer-session', 'unopened-session', ...(options.longList ? ['extra-reviewer-1', 'extra-reviewer-2', 'extra-reviewer-3', 'extra-reviewer-4', 'extra-reviewer-5'] : [])];
  boundary.setRows(serverId, sessionIds);
  boundary.http.answer(serverId, '/v1/teams/list', { body: { items: [], nextCursor: null } });
  for (const id of sessionIds) {
    const session = createSessionFixture({ id, serverId, encryptionMode: 'plain', access: createSessionAccessFixture('owner'),
      metadata: { machineId: 'review-machine', path: options.directory ?? '/work', host: 'laptop', flavor: 'codex' } });
    boundary.http.answer(serverId, `/v2/sessions/${id}`, { body: createPlainSessionByIdResponseFixture(session) });
    if (options.sheet && id === 'source-session') storage.getState().applySessions([session]);
  }
  boundary.http.answer(serverId, '/v1/sessions/source-session/messages', { body: { messages: [{
    id: 'committed-answer', seq: 7, localId: null, createdAt: 1, messageRole: 'agent',
    content: { t: 'plain', v: { role: 'agent', content: { type: 'text', text: sourceText } } },
  }], hasMore: false, nextBeforeSeq: null } });
  const source = { kind: 'session' as const, message: { kind: 'session' as const,
    session: { serverId, sessionId: 'source-session' }, messageId: 'committed-answer' } };
  const previewPath = '/v1/discussions/second-opinion/preview';
  boundary.http.answer(serverId, `POST ${previewPath}`, { select: input => {
    const request = input as { reviewers: Array<{ selection: unknown; participantSlotId?: string }> };
    return { body: { ok: true, value: DiscussionSecondOpinionPreviewV1Schema.parse({ source,
      sourceAudienceAccountIds: [boundary.accountId(serverId)], sourceContentReady: true,
      discussionAudienceAccountIds: [boundary.accountId(serverId)], missingDiscussionSourceAccountIds: [],
      discussionDisclosure: { ok: true }, canGrantSource: true, reviewers: request.reviewers.map(reviewer => ({
        ...reviewer, sourceAccess: 'read', runtimeAccountId: boundary.accountId(serverId),
        audienceAccountIds: [boundary.accountId(serverId)], missingSourceAccountIds: [], canGrantSource: true, disclosure: { ok: true },
      })) }) } };
  } });
  boundary.http.answer(serverId, 'POST /v1/discussions', { status: 503, body: { error: 'unavailable' } });
  const machines = Object.entries(options.machines ?? { 'review-machine': 'off' }).map(([id, power]) => createMachineFixture({ id, active: power === 'on',
    activeAt: power === 'on' ? Date.now() : 0, metadata: { ...createMachineFixture().metadata!, displayName: id === 'review-machine' ? 'Review computer' : id } }));
  storage.setState({ machineListByServerId: { ...storage.getState().machineListByServerId, [serverId]: machines } });
  // Otherwise nothing is known yet about whether the computer is on.
  if (options.machines) publishMachineActivityForTest(machines);
  const sourcePaneScopeId = createSessionPaneScopeId('source-session', serverId, 'second-opinion-source');
  let setActive: (active: boolean) => void = () => {};
  let commits = 0;
  const markerNavigation = vi.fn();
  if (options.resultAndMarkers) boundary.http.answer(serverId, 'GET /v1/discussions', { body: { discussions: [], nextCursor: null } });
  const renderers = createSessionDetailsSurfaceRenderers({ sessionId: 'source-session', serverId, scopeId: sourcePaneScopeId,
    sessionScreenTestIdsEnabled: true,
    openFileTab: () => {}, getStartEditingFileHandler: () => () => {}, closeDetailsTab: () => {} });
  const paneScope = { kind: 'session' as const, sessionId: 'source-session', serverId, machineId: 'review-machine' };
  function Pane() {
    const [active, updateActive] = React.useState(true);
    setActive = updateActive;
    const pane = useAppPaneScope(sourcePaneScopeId);
    const open = useOpenDiscussionSecondOpinion(sourcePaneScopeId);
    React.useEffect(() => { open({ source, sourceText, intent: options.intent ?? 'second_opinion', onNavigate: () => {} }); }, [open]);
    const tab = pane.scopeState?.details.tabs.find(tab => tab.kind === 'secondOpinion'
      || (options.resultAndMarkers && tab.kind === 'discussion'));
    if (!tab) return null;
    const input: DetailsSurfaceRenderInputV1 = { tab, scope: paneScope, region: 'details', active, callbacks: { replaceTab: pane.replaceDetailsTab },
      descriptor: createDetailsSurfaceDescriptor({ tab, scope: paneScope, region: 'details' }) };
    return <React.Profiler id="second-opinion" onRender={() => { commits += 1; }}>
      {renderers.find(renderer => renderer.id === (tab.kind === 'discussion' ? 'session-discussion' : 'session-second-opinion'))!.render(input)}
    </React.Profiler>;
  }
  function NoPane() {
    const open = useOpenDiscussionSecondOpinion(sourcePaneScopeId);
    React.useEffect(() => { open({ source, sourceText, intent: options.intent ?? 'second_opinion', onNavigate: () => {} }); }, [open]);
    return null;
  }
  const content = <><SourcePaneProbe scopeId={sourcePaneScopeId} />{options.sheet
    ? <ModalProvider><DetailsStartSheetHost><NoPane /></DetailsStartSheetHost></ModalProvider>
    : options.resultAndMarkers ? <SessionDiscussionSourceLinksProvider sessionId="source-session" serverId={serverId}>
      <DiscussionSourceMarkers source={source.message} navigate={markerNavigation} />
      <DiscussionSourceMarkers source={{ ...source.message, messageId: 'unselected-answer' }} navigate={markerNavigation} />
      <Pane />
    </SessionDiscussionSourceLinksProvider> : <Pane />}</>;
  const screen = options.approvalReview
    ? await (await import('@/dev/testkit/harness/mountedCurrentUiContext')).renderMountedCurrentUiContext(<ModalProvider>{content}</ModalProvider>)
    : await renderScreen(<AppPaneProvider>{content}</AppPaneProvider>);
  // The start has chosen its first suitable one and read what that one may see; each case begins from the person's own choice.
  if (!options.sharedWorkflow && options.sharingEnabled !== false && options.intent !== 'discuss' && options.suggestion !== 'pending') {
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
    const { requests } = boundary.http;
    for (let index = requests.length - 1; index >= 0; index -= 1) if (requests[index]!.path.split('?')[0] === previewPath) requests.splice(index, 1);
  }
  return { screen, serverId, previewPath, markerNavigation, setActive: (active: boolean) => setActive(active), commits: () => commits };
}

it('mounts the real Start form inside a wide transcript host without a Details renderer', async () => {
  const { screen } = await mount({ sheet: true });
  await vi.waitFor(() => expect(screen.findByTestId('contextual-start-composer')).not.toBeNull());
  const { PhoneDetailsStartSheet } = await import('@/components/appShell/panes/details/PhoneDetailsStartSheet');
  expect(screen.findAllByType(PhoneDetailsStartSheet)).toHaveLength(1);
  expect(screen.findByTestId('second-opinion.question')).not.toBeNull();
  expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
  await act(async () => Modal.hideAll());
  expect(screen.findByTestId('contextual-start-composer')).toBeNull();
  await screen.unmount();
});

type WhoScreen = Awaited<ReturnType<typeof renderScreen>>;
type WhoOption = Readonly<{ id: string; subtitle?: string }>;
/** The Who list's choices in reading order (tiles, then the list's own rows), from the shared picker's one list. */
function whoOptions(screen: WhoScreen): WhoOption[] {
  const list = screen.findAll(node => node.props?.testID === 'contextual-start-who' && Array.isArray(node.props?.rootStep?.sections))[0];
  return ((list?.props.rootStep.sections ?? []) as Array<{ options?: WhoOption[] }>).flatMap(section => section.options ?? []);
}
const whoOptionIds = (screen: WhoScreen) => whoOptions(screen).map(option => option.id);
const whoOption = (screen: WhoScreen, id: string) => whoOptions(screen).find(option => option.id === id);
/** The kind heading over an option: under All the picker sections tiles by kind (owner ruling F17). */
function whoSectionTitle(screen: WhoScreen, id: string): string | undefined {
  const list = screen.findAll(node => node.props?.testID === 'contextual-start-who' && Array.isArray(node.props?.rootStep?.sections))[0];
  return ((list?.props.rootStep.sections ?? []) as Array<{ title?: string; options?: WhoOption[] }>)
    .find(section => (section.options ?? []).some(option => option.id === id))?.title;
}
/** Chosen reviewer tiles: the tile's own checkbox control reports it is checked. */
function chosenReviewerTiles(screen: WhoScreen) {
  return screen.findAllByType(ListOptionPressable)
    .filter(tile => String(tile.props.testID ?? '').startsWith('second-opinion.reviewer:') && tile.props.accessibilityState?.checked === true);
}

it.each([false, true])('offers selectable Account people with folded=%s and makes each Who and Where decision once', async (longList) => {
  const { screen, serverId, previewPath } = await mount({ pane: true, longList });
  const { SelectionList } = await import('@/components/ui/selectionList');
  const { FieldTextInput } = await import('@/components/ui/forms/FieldTextInput');
  await vi.waitFor(() => expect(screen.findByTestId('contextual-start-composer')).not.toBeNull());
  const whoSections = () => screen.findAllByType(SelectionList).find(node => node.props.testID === 'contextual-start-who')!
    .props.rootStep.sections as Array<{ id: string; options?: Array<{ id: string }> }>;
  // Long or short, people are reached through the list's one row that opens the rest.
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewers-more')).not.toBeNull());
  expect(whoSections().map(section => section.id)).not.toContain('people');
  await screen.pressByTestIdAsync('second-opinion.reviewers-more');
  expect(whoSections().map(section => section.id)).toContain('people');
  expect(screen.findAllByType(SelectionList).filter(node => node.props.testID === 'contextual-start-who')).toHaveLength(1);
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  expect(boundary.http.requestsFor(previewPath)).toHaveLength(1);
  await screen.pressByTestIdAsync('second-opinion.reviewer:unopened-session');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  expect(boundary.http.requestsFor(previewPath)).toHaveLength(2);
  expect(screen.findAllByType(WorkflowProjectTargetControl)).toHaveLength(1);
  const target = { machineId: 'review-machine', directory: '/chosen-once' };
  await act(async () => screen.findByType(WorkflowProjectTargetControl).props.onChange(target));
  expect(screen.findByType(WorkflowProjectTargetControl).props.target).toBe(target);
  expect(screen.findAllByType(FieldTextInput).filter(node => node.props.testID === 'second-opinion.question')).toHaveLength(1);
  boundary.http.answer(serverId, '/v1/user/search', { body: { users: [{
    id: 'human-reviewer', firstName: 'Ada', lastName: null, username: 'ada', avatar: null,
    bio: null, status: 'none', publicKey: null,
  }], nextCursor: null } });
  await act(async () => screen.changeTextByTestId('contextual-start-who:header:input', 'Ada'));
  await vi.waitFor(() => expect(screen.findByTestId('discussion-invite-person-human-reviewer')).not.toBeNull());
  await screen.pressByTestIdAsync('discussion-invite-person-human-reviewer');
  await vi.waitFor(() => expect(boundary.http.requestsFor(previewPath)).toHaveLength(3));
  expect(boundary.http.requestsFor(previewPath).at(-1)?.input).toMatchObject({ participants: [{ kind: 'account', accountId: 'human-reviewer' }] });
  expect(screen.findAllByType(SelectionList).find(node => node.props.testID === 'contextual-start-who')!.props.selection.selectedIds)
    .toContain('account:human-reviewer');
  expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
  await screen.unmount();
});

it('asks one person who cannot read the Session yet: says it is shared with them, shares it and asks them', async () => {
  const { screen, serverId, previewPath } = await mount({ pane: true });
  const viewer = boundary.accountId(serverId);
  const source = { kind: 'session', message: { kind: 'session', session: { serverId, sessionId: 'source-session' }, messageId: 'committed-answer' } };
  boundary.http.answer(serverId, `POST ${previewPath}`, { select: input => {
    const people = ((input as { participants?: Array<{ accountId: string }> }).participants ?? []).map(person => person.accountId);
    return { body: { ok: true, value: DiscussionSecondOpinionPreviewV1Schema.parse({ source, sourceAudienceAccountIds: [viewer],
      sourceContentReady: true, discussionAudienceAccountIds: [viewer, ...people], missingDiscussionSourceAccountIds: people,
      discussionDisclosure: people.length ? { ok: false, reason: 'destination_audience_broader' } : { ok: true },
      canGrantSource: true, reviewers: [] }) } };
  } });
  boundary.http.answer(serverId, '/v1/user/search', { body: { users: [{
    id: 'human-reviewer', firstName: 'Ada', lastName: null, username: 'ada', avatar: null, bio: null, status: 'none', publicKey: null,
  }], nextCursor: null } });
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewers-more')).not.toBeNull());
  await screen.pressByTestIdAsync('second-opinion.reviewers-more');
  await vi.waitFor(() => expect(screen.findByTestId('contextual-start-who:header:input')).not.toBeNull());
  await act(async () => screen.changeTextByTestId('contextual-start-who:header:input', 'Ada'));
  await vi.waitFor(() => expect(screen.findByTestId('discussion-invite-person-human-reviewer')).not.toBeNull());
  await screen.pressByTestIdAsync('discussion-invite-person-human-reviewer');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  const { t } = await import('@/text');
  const words = screen.getTextContent();
  expect(words).toContain(t('session.collaboration.discussion.secondOpinion.shareAndAsk'));
  expect(words).toContain(t('session.collaboration.discussion.secondOpinion.grantTitle', { name: 'Ada' }));
  await screen.pressByTestIdAsync('second-opinion.ask');
  await vi.waitFor(() => expect(boundary.http.requestsFor('/v2/sessions/access-grants/set').at(-1)?.input)
    .toMatchObject({ subject: { kind: 'account', accountId: 'human-reviewer' }, accessLevel: 'view' }));
  await screen.unmount();
});

it('says whom to choose when a reviewer Session is read by somebody who is not asked', async () => {
  const { screen, serverId, previewPath } = await mount({ pane: true });
  const viewer = boundary.accountId(serverId);
  const source = { kind: 'session', message: { kind: 'session', session: { serverId, sessionId: 'source-session' }, messageId: 'committed-answer' } };
  boundary.http.answer(serverId, `POST ${previewPath}`, { select: input => {
    const request = input as { reviewers: Array<{ selection: unknown }>; participants?: Array<{ accountId: string }> };
    const audience = [viewer, ...(request.participants ?? []).map(person => person.accountId)];
    const chosen = audience.includes('session-owner');
    return { body: { ok: true, value: DiscussionSecondOpinionPreviewV1Schema.parse({ source, sourceAudienceAccountIds: [viewer, 'session-owner'],
      sourceContentReady: true, discussionAudienceAccountIds: audience, missingDiscussionSourceAccountIds: [], discussionDisclosure: { ok: true },
      canGrantSource: true, reviewers: request.reviewers.map(reviewer => ({ ...reviewer, sourceAccess: 'read', runtimeAccountId: 'session-owner',
        audienceAccountIds: [viewer, 'session-owner'], missingSourceAccountIds: [], canGrantSource: true,
        disclosure: chosen ? { ok: true } : { ok: false, reason: 'destination_runtime_not_allowed' } })) }) } };
  } });
  boundary.http.answer(serverId, '/v1/user/search', { body: { users: [{
    id: 'session-owner', firstName: 'Ada', lastName: null, username: 'ada', avatar: null, bio: null, status: 'none', publicKey: null,
  }], nextCursor: null } });
  try {
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
    await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
    const choose = (people: string) => t('session.collaboration.discussion.secondOpinion.disclosure.choosePeople', { people });
    await vi.waitFor(() => expect(screen.getTextContent()).toContain(choose(t('accountDisplay.unnamed'))));
    expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(true);
    await screen.pressByTestIdAsync('second-opinion.reviewers-more');
    await act(async () => screen.changeTextByTestId('contextual-start-who:header:input', 'Ada'));
    await vi.waitFor(() => expect(screen.findByTestId('discussion-invite-person-session-owner')).not.toBeNull());
    await screen.pressByTestIdAsync('discussion-invite-person-session-owner');
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  } finally { await screen.unmount(); }
});

it.each(['may share', 'may not share'])('says who runs a colleague\'s Session and asks it after sharing with them (%s)', async (right) => {
  const mayShare = right === 'may share';
  const { screen, serverId, previewPath } = await mount({ pane: true });
  const viewer = boundary.accountId(serverId);
  const source = { kind: 'session', message: { kind: 'session', session: { serverId, sessionId: 'source-session' }, messageId: 'committed-answer' } };
  boundary.http.answer(serverId, `POST ${previewPath}`, { select: input => {
    const request = input as { reviewers: Array<{ selection: unknown }>; participants?: Array<{ accountId: string }> };
    const audience = [viewer, ...(request.participants ?? []).map(person => person.accountId)];
    const added = audience.includes('session-owner');
    return { body: { ok: true, value: DiscussionSecondOpinionPreviewV1Schema.parse({ source, sourceAudienceAccountIds: [viewer],
      sourceContentReady: true, discussionAudienceAccountIds: audience, missingDiscussionSourceAccountIds: added ? ['session-owner'] : [],
      discussionDisclosure: added ? { ok: false, reason: 'destination_audience_broader' } : { ok: true },
      canGrantSource: mayShare, reviewers: request.reviewers.map(reviewer => ({ ...reviewer, sourceAccess: 'read', runtimeAccountId: 'session-owner',
        audienceAccountIds: [viewer, 'session-owner'], missingSourceAccountIds: ['session-owner'], canGrantSource: mayShare,
        disclosure: { ok: false, reason: added ? 'destination_audience_broader' : 'destination_runtime_not_allowed' } })) }) } };
  } });
  boundary.http.answer(serverId, '/v2/sessions/access-grants/set', { status: 503, body: { error: 'unavailable' } });
  const text = 'session.collaboration.discussion.secondOpinion';
  const person = t('accountDisplay.unnamed');
  try {
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
    await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
    if (!mayShare) {
      await vi.waitFor(() => expect(screen.getTextContent()).toContain(t(`${text}.grantUnavailable`, { name: person })));
      expect(screen.findByTestId('second-opinion.add-people')).toBeNull();
      expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(true);
      return;
    }
    await vi.waitFor(() => expect(screen.getTextContent()).toContain(t(`${text}.disclosure.sharePeople`, { people: person })));
    expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(true);
    await screen.pressByTestIdAsync('second-opinion.add-people');
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
    expect(screen.getTextContent()).toContain(t(`${text}.shareAndAsk`));
    // Adding somebody to the form shares nothing; only the press that says so does.
    expect(boundary.http.requestsFor('/v2/sessions/access-grants/set')).toHaveLength(0);
    await screen.pressByTestIdAsync('second-opinion.ask');
    await vi.waitFor(() => expect(boundary.http.requestsFor('/v2/sessions/access-grants/set').at(-1)?.input)
      .toMatchObject({ subject: { kind: 'account', accountId: 'session-owner' }, accessLevel: 'view' }));
  } finally { await screen.unmount(); }
});

it('names the person who gets to read the Session, not the reviewer who already can', async () => {
  const { screen, serverId, previewPath } = await mount({ pane: true });
  const viewer = boundary.accountId(serverId);
  const source = { kind: 'session', message: { kind: 'session', session: { serverId, sessionId: 'source-session' }, messageId: 'committed-answer' } };
  // A colleague reads the reviewer's Session too, so they join the Discussion and need the source as well.
  boundary.http.answer(serverId, `POST ${previewPath}`, { select: input => {
    const request = input as { reviewers: Array<{ selection: unknown }>; participants?: Array<{ accountId: string }> };
    const audience = [viewer, ...(request.participants ?? []).map(person => person.accountId)];
    const added = audience.includes('session-reader');
    return { body: { ok: true, value: DiscussionSecondOpinionPreviewV1Schema.parse({ source, sourceAudienceAccountIds: [viewer],
      sourceContentReady: true, discussionAudienceAccountIds: audience, missingDiscussionSourceAccountIds: added ? ['session-reader'] : [],
      discussionDisclosure: added ? { ok: false, reason: 'destination_audience_broader' } : { ok: true },
      canGrantSource: true, reviewers: request.reviewers.map(reviewer => ({ ...reviewer, sourceAccess: 'read', runtimeAccountId: viewer,
        audienceAccountIds: [viewer, 'session-reader'], missingSourceAccountIds: ['session-reader'], canGrantSource: true,
        disclosure: { ok: false, reason: added ? 'destination_audience_broader' : 'destination_runtime_not_allowed' } })) }) } };
  } });
  const grantTitle = (name: string) => t('session.collaboration.discussion.secondOpinion.grantTitle', { name });
  const [beforeName, afterName] = grantTitle('|').split('|') as [string, string];
  try {
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
    await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.add-people')).not.toBeNull());
    await screen.pressByTestIdAsync('second-opinion.add-people');
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
    const text = screen.getTextContent();
    expect(text).toContain(grantTitle(t('accountDisplay.unnamed')));
    expect(text.split(beforeName).slice(1).filter(rest => rest.includes(afterName))).toHaveLength(1);
  } finally { await screen.unmount(); }
});

it('says in Discuss, too, what a chosen reviewer can read', async () => {
  const { screen } = await mount({ intent: 'discuss' });
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  const reads = t('session.collaboration.discussion.secondOpinion.readsAsYouBody');
  expect(screen.getTextContent()).not.toContain(reads);
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await vi.waitFor(() => expect(screen.getTextContent()).toContain(reads));
});

it('quotes the answer as the person read it, without its Markdown syntax', async () => {
  const { screen } = await mount({ sheet: true, sourceText: 'The alert references a **failed rollback** (`rollback_id_7`).' });
  await vi.waitFor(() => expect(screen.getTextContent()).toContain('The alert references a failed rollback (rollback_id_7).'));
  expect(screen.getTextContent()).not.toContain('**');
  await screen.unmount();
});

it('replaces its start destination immediately with the accepted Discussion and publishes one source message', async () => {
  await (await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage')).prepareSessionDraftPersistenceStorage();
  const directory = `/work/${'nested-review-source/'.repeat(96)}`;
  const sourceText = Array.from({ length: 128 }, (_, index) => `Source line ${index}: ${directory}/answer.ts`).join('\n');
  const { screen, serverId, markerNavigation } = await mount({ pane: true, intent: 'discuss', sharingEnabled: true,
    sourceText, directory, resultAndMarkers: true });
  const thread = answerDiscussionThreadForTests(boundary.http, serverId, { accountId: boundary.accountId(serverId),
    loseCreate: false, loseFirstRejoin: false });
  const selectedResultReads = () => ({
    summaries: boundary.http.requestsFor('/v1/discussions/committed-thread').length,
    messages: boundary.http.requests.filter(request => request.path.split('?')[0]
      === '/v1/discussions/committed-thread/messages').length,
  });
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  expect(selectedResultReads()).toEqual({ summaries: 0, messages: 0 });
  await act(async () => screen.changeTextByTestId('second-opinion.question', 'Please discuss this tradeoff.'));
  await screen.pressByTestIdAsync('second-opinion.ask');
  await vi.waitFor(() => expect(sourcePane.scopeState?.details.tabs.map(tab => tab.kind)).toEqual(['discussion']));
  expect(screen.findByTestId('second-opinion.open')).toBeNull();
  expect(thread.messages).toHaveLength(1);
  const creates = boundary.http.requestsFor('/v1/discussions').filter(request => request.input !== null);
  expect(creates).toHaveLength(1);
  expect(creates[0]?.input).toMatchObject({
    firstMessage: { content: { t: 'plain', v: { parts: [
      { t: 'text', text: sourceText }, { t: 'text', text: 'Please discuss this tradeoff.' },
    ] } } },
  });
  // Opening the result projects its summary, then the message Action reads the
  // raw Discussion mode/key separately because its message response carries neither.
  await vi.waitFor(() => expect(selectedResultReads()).toEqual({ summaries: 2, messages: 1 }));
  expect(boundary.http.requests.filter(request => /^\/v1\/discussions\/[^/]+\/messages$/.test(request.path.split('?')[0]!))
    .map(request => request.path.split('?')[0])).toEqual(['/v1/discussions/committed-thread/messages']);
  // The synthetic HTTP Home has no server push producer. Deliver its committed
  // resource change at the existing Account-change transport sink; the real
  // repository/list projection, marker and detail readers remain intact.
  await act(async () => publishMountedDiscussionChanges({ serverId, accountId: boundary.accountId(serverId),
    changes: [{ cursor: 1, kind: 'discussion', entityId: 'committed-thread', changedAt: 1 }] }));
  await vi.waitFor(() => expect(screen.findAllHostsByTestId('transcript-message-discussion:committed-thread')).toHaveLength(1));
  expect(markerNavigation).toHaveBeenCalledTimes(0);
  await screen.pressByTestIdAsync('transcript-message-discussion:committed-thread');
  expect(markerNavigation).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('/discussions/committed-thread?'));
  // A relevant push repeats the projected-summary + message/key pair. This
  // Session anchor has no Doc firstMessage root to reopen as a third message read.
  await vi.waitFor(() => expect(selectedResultReads()).toEqual({ summaries: 4, messages: 2 }));
  expect(boundary.http.requests.filter(request => request.path.split('?')[0]
    === '/v1/discussions/committed-thread/messages').map(request => {
      const query = new URL(request.path, 'https://home.invalid').searchParams;
      return { messageId: query.get('messageId'), afterSeq: query.get('afterSeq') };
    })).toEqual([{ messageId: null, afterSeq: null }, { messageId: null, afterSeq: '1' }]);
  expect(boundary.http.requests.filter(request => /^\/v1\/discussions\/[^/]+\/messages$/.test(request.path.split('?')[0]!))
    .every(request => request.path.split('?')[0] === '/v1/discussions/committed-thread/messages')).toBe(true);
  await screen.unmount();
});

it('publishes no unchanged opinion draft and keeps retry identities through a real question edit', async () => {
  const { screen, serverId } = await mount({ pane: true, intent: 'discuss' });
  const { createDiscussionSecondOpinionController } = await import('./discussionSecondOpinionController');
  const controller = createDiscussionSecondOpinionController({ scope: { serverId, accountId: boundary.accountId(serverId) },
    availability: 'available', source: { kind: 'session', message: { kind: 'session',
      session: { serverId, sessionId: 'source-session' }, messageId: 'committed-answer' } },
    draft: { title: 'Review', question: 'Question', reviewers: [] } });
  const publication = vi.fn();
  const unsubscribe = controller.subscribe(publication);
  const initial = controller.getSnapshot();
  controller.updateDraft({ ...initial.draft, reviewers: [...initial.draft.reviewers] });
  expect(controller.getSnapshot()).toBe(initial);
  expect(publication).not.toHaveBeenCalled();
  controller.updateDraft({ ...initial.draft, question: 'Edited' });
  expect(publication).toHaveBeenCalledOnce();
  expect(controller.getSnapshot().retry).toBe(initial.retry);
  unsubscribe();
  await screen.unmount();
});

// A basic native confirmation reaches the testkit Modal boundary. A carried review uses its real card controls.
function inPlaceApproval() {
  const decision = createDeferred<boolean>();
  const confirm = vi.spyOn(Modal, 'confirm').mockReturnValue(decision.promise);
  return {
    async review(screen: Awaited<ReturnType<typeof renderScreen>>) {
      return await waitForHomeGovernance(() => {
        if (screen.findByTestId('actions.confirmation-review.decision-approve')) {
          return (approve: boolean) => act(() => screen.pressByTestId(
            `actions.confirmation-review.decision-${approve ? 'approve' : 'reject'}`,
          ));
        }
        expect(confirm).toHaveBeenCalledTimes(1);
        return decision.resolve;
      });
    },
    dispose() { decision.resolve(false); confirm.mockRestore(); },
  };
}

it.each(['preview', 'ask'] as const)('asks the present person in place during %s before doing the work', async phase => {
  const { screen, serverId, previewPath } = await mount({ approvalReview: true });
  const approval = inPlaceApproval();
  try {
    if (phase === 'preview') await boundary.http.requireUiApproval(serverId, 'discussion.second_opinion.start');
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
    act(() => screen.pressByTestId('second-opinion.reviewer:reviewer-session'));
    if (phase === 'ask') {
      await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
      await boundary.http.requireUiApproval(serverId, 'discussion.second_opinion.start');
      act(() => screen.pressByTestId('second-opinion.ask'));
    }
    const answer = await approval.review(screen);
    expect(screen.findByTestId('second-opinion.approval-pending')).toBeNull();
    expect(screen.findByTestId('second-opinion.failed')).toBeNull();
    expect(boundary.http.artifacts(serverId).list()).toEqual([]);
    expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
    if (phase === 'preview') expect(boundary.http.requestsFor(previewPath)).toHaveLength(0);
    answer(false);
    if (phase === 'ask') {
      await waitForHomeGovernance(() => expect(screen.findByTestId('second-opinion.failed')).not.toBeNull());
      expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false);
    }
    expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
  } finally { approval.dispose(); await screen.unmount(); }
});

it.each(['approve', 'reject'] as const)('settles Discuss %s in place without resubmitting the form', async decision => {
  const { screen, serverId } = await mount({ pane: true, intent: 'discuss', resultAndMarkers: true, sharingEnabled: true, approvalReview: true });
  const thread = answerDiscussionThreadForTests(boundary.http, serverId, { accountId: boundary.accountId(serverId),
    loseCreate: false, loseFirstRejoin: false });
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  await boundary.http.requireUiApproval(serverId, 'discussion.create');
  const approval = inPlaceApproval();
  try {
    act(() => screen.pressByTestId('second-opinion.ask'));
    const answer = await approval.review(screen);
    expect(screen.findByTestId('second-opinion.approval-pending')).toBeNull();
    expect(thread.messages).toHaveLength(0);
    answer(decision === 'approve');
    if (decision === 'approve') {
      await waitForHomeGovernance(() => expect(sourcePane.scopeState?.details.tabs.map(tab => tab.kind)).toEqual(['discussion']));
      expect(thread.messages).toHaveLength(1);
      expect(boundary.http.requestsFor('/v1/discussions').filter(request => request.input !== null)).toHaveLength(1);
      await act(async () => publishMountedDiscussionChanges({ serverId, accountId: boundary.accountId(serverId),
        changes: [{ cursor: 1, kind: 'discussion', entityId: 'committed-thread', changedAt: 1 }] }));
      await vi.waitFor(() => expect(screen.findAllHostsByTestId('transcript-message-discussion:committed-thread')).toHaveLength(1));
    } else {
      await waitForHomeGovernance(() => expect(screen.findByTestId('second-opinion.failed')).not.toBeNull());
      expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false);
      await act(async () => screen.changeTextByTestId('second-opinion.question', 'A revised question'));
      expect(screen.findByTestId('second-opinion.question')?.props.value).toBe('A revised question');
      expect(thread.messages).toHaveLength(0);
    }
    expect(boundary.http.artifacts(serverId).list()).toEqual([]);
  } finally { approval.dispose(); await screen.unmount(); }
});

it.each(['approve', 'reject'] as const)('settles opinion Ask %s in place without another admission', async decision => {
  const { screen, serverId } = await mount({ pane: true, resultAndMarkers: true, sharingEnabled: true, approvalReview: true });
  const thread = answerDiscussionThreadForTests(boundary.http, serverId, { accountId: boundary.accountId(serverId),
    loseCreate: false, loseFirstRejoin: false });
  boundary.http.answer(serverId, 'POST /v1/discussions/committed-thread/participants/invite', { body: {
    discussionId: 'committed-thread', ownerAccountId: boundary.accountId(serverId), access: 'owner', grants: [], changed: true,
  } });
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  await boundary.http.requireUiApproval(serverId, 'discussion.second_opinion.start');
  const approval = inPlaceApproval();
  try {
    act(() => screen.pressByTestId('second-opinion.ask'));
    const answer = await approval.review(screen);
    expect(screen.findByTestId('second-opinion.approval-pending')).toBeNull();
    expect(thread.messages).toHaveLength(0);
    answer(decision === 'approve');
    if (decision === 'approve') {
      await waitForHomeGovernance(() => expect(sourcePane.scopeState?.details.tabs.map(tab => tab.kind)).toEqual(['discussion']));
      expect(thread.messages).toHaveLength(2); // One source quote and one addressed question, one anchored Discussion.
      expect(boundary.http.requestsFor('/v1/discussions').filter(request => request.input !== null)).toHaveLength(1);
      expect(thread.stored()?.discussion.anchor).toMatchObject({ kind: 'session', sessionId: 'source-session', messageId: 'committed-answer' });
      await act(async () => publishMountedDiscussionChanges({ serverId, accountId: boundary.accountId(serverId),
        changes: [{ cursor: 1, kind: 'discussion', entityId: 'committed-thread', changedAt: 1 }] }));
      await vi.waitFor(() => expect(screen.findAllHostsByTestId('transcript-message-discussion:committed-thread')).toHaveLength(1));
    } else {
      await waitForHomeGovernance(() => expect(screen.findByTestId('second-opinion.failed')).not.toBeNull());
      expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false);
      expect(thread.messages).toHaveLength(0);
    }
    expect(boundary.http.artifacts(serverId).list()).toEqual([]);
  } finally { approval.dispose(); await screen.unmount(); }
});

it('retains the opinion preview while its in-place review waits and executes it once', async () => {
  const { screen, serverId, previewPath } = await mount({ approvalReview: true });
  const { createDiscussionSecondOpinionController } = await import('./discussionSecondOpinionController');
  const controller = createDiscussionSecondOpinionController({ scope: { serverId, accountId: boundary.accountId(serverId) },
    availability: 'available', source: { kind: 'session', message: { kind: 'session',
      session: { serverId, sessionId: 'source-session' }, messageId: 'committed-answer' } },
    draft: { title: 'Review', question: 'Question', reviewers: [] } });
  await boundary.http.requireUiApproval(serverId, 'discussion.second_opinion.start');
  const approval = inPlaceApproval();
  const before = boundary.http.requestsFor(previewPath).length;
  try {
    const preview = controller.preview();
    const answer = await approval.review(screen);
    expect(controller.getSnapshot()).toMatchObject({ working: true, approval: null, preview: null });
    await expect(controller.preview()).resolves.toBeUndefined();
    expect(boundary.http.requestsFor(previewPath)).toHaveLength(before);
    answer(true);
    await waitForHomeGovernance(() => expect(controller.getSnapshot().working).toBe(false));
    await expect(preview).resolves.toMatchObject({ kind: 'succeeded', value: { status: 'preview' } });
    expect(boundary.http.requestsFor(previewPath)).toHaveLength(before + 1);
    expect(boundary.http.artifacts(serverId).list()).toEqual([]);
  } finally { approval.dispose(); await screen.unmount(); }
});

it('submits an edited question once using the shown disclosure consent', async () => {
  const { screen, serverId, previewPath } = await mount();
  try {
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
    await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
    const previews = boundary.http.requestsFor(previewPath).length;
    await act(async () => screen.changeTextByTestId('second-opinion.question', 'An edited question'));
    await screen.pressByTestIdAsync('second-opinion.ask');
    await vi.waitFor(() => expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(1));
    // Ask owns one fresh admission. Editing text does not add another preview request.
    expect(boundary.http.requestsFor(previewPath)).toHaveLength(previews + 1);
    expect(boundary.http.requestsFor('/v1/discussions')[0]?.input).toMatchObject({
      firstMessage: { content: { t: 'plain', v: { parts: [{ t: 'text', text: 'The source answer.' }] } } },
    });
  } finally { await screen.unmount(); }
});

it('shows the executor consent change when a recipient is added after editing the question', async () => {
  const { screen, serverId, previewPath } = await mount();
  try {
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
    await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
    const accountId = boundary.accountId(serverId);
    boundary.http.answer(serverId, `POST ${previewPath}`, { select: raw => {
      const request = raw as { reviewers: Array<{ selection: unknown; participantSlotId?: string }> };
      return { body: { ok: true, value: DiscussionSecondOpinionPreviewV1Schema.parse({
        source: { kind: 'session', message: { kind: 'session', session: { serverId, sessionId: 'source-session' }, messageId: 'committed-answer' } },
        sourceAudienceAccountIds: [accountId], sourceContentReady: true,
        discussionAudienceAccountIds: [accountId], missingDiscussionSourceAccountIds: [],
        discussionDisclosure: { ok: true }, canGrantSource: true,
        reviewers: request.reviewers.map(reviewer => ({ ...reviewer, sourceAccess: 'read',
          runtimeAccountId: accountId, audienceAccountIds: [accountId, 'new-reader'], missingSourceAccountIds: ['new-reader'],
          canGrantSource: true, disclosure: { ok: false, reason: 'destination_audience_broader' } })),
      }) } };
    } });
    await act(async () => screen.changeTextByTestId('second-opinion.question', 'An edited question'));
    await screen.pressByTestIdAsync('second-opinion.ask');
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.changed')).not.toBeNull());
    expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
    expect(boundary.http.requestsFor('/v1/sessions/source-session/access/grants')).toHaveLength(0);
  } finally { await screen.unmount(); }
});

it('retains the edited question, reviewers and explicit placement across withdrawn and renewed same-Account credentials', async () => {
  const { screen, serverId, previewPath } = await mount({ pane: true });
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  await screen.pressByTestIdAsync('second-opinion.reviewer:unopened-session');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  const placement = { machineId: 'review-machine', directory: '/explicit-review' };
  await act(async () => screen.findByType(WorkflowProjectTargetControl).props.onChange(placement));
  const question = 'Keep the question edited after choosing the reviewers';
  await act(async () => screen.changeTextByTestId('second-opinion.question', question));
  const release = createDeferred<void>();
  const originalRead = TokenStorage.getCredentialsForServerUrl.bind(TokenStorage);
  const reader = vi.spyOn(TokenStorage, 'getCredentialsForServerUrl').mockImplementation(async (...args) => {
    if (args[1]?.serverId === serverId) await release.promise;
    return originalRead(...args);
  });
  try {
    await act(async () => boundary.switchAccount(serverId, boundary.accountId(serverId)));
    expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(true);
    expect(screen.findByTestId('second-opinion.question')?.props.value).toBe(question);
    expect(screen.findByType(WorkflowProjectTargetControl).props.target).toEqual(placement);
    const selectedDuringRenewal = chosenReviewerTiles(screen);
    expect(selectedDuringRenewal).toHaveLength(2);
    expect(selectedDuringRenewal.every(tile => tile.props.disabled)).toBe(true);
    const requests = boundary.http.requestsFor('/v1/discussions').length;
    await screen.pressByTestIdAsync('second-opinion.ask');
    expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(requests);
    await act(async () => release.resolve());
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
    expect(screen.findByTestId('second-opinion.question')?.props.value).toBe(question);
    expect(screen.findByType(WorkflowProjectTargetControl).props.target).toEqual(placement);
    expect(chosenReviewerTiles(screen)).toHaveLength(2);
    await act(async () => setSharing(serverId, false));
    const previews = boundary.http.requestsFor(previewPath).length;
    await screen.pressByTestIdAsync('second-opinion.ask');
    expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(requests);
    expect(boundary.http.requestsFor(previewPath)).toHaveLength(previews);
    await act(async () => setSharing(serverId, true));
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
    await screen.pressByTestIdAsync('second-opinion.ask');
    await vi.waitFor(() => expect(boundary.http.requestsFor('/v1/discussions').length).toBeGreaterThan(requests));
    expect(boundary.http.requestsFor(previewPath).at(-1)?.input).toMatchObject({ reviewers: [expect.anything(), expect.anything()] });
  } finally {
    release.resolve(); reader.mockRestore(); await screen.unmount();
  }
});

it('retires the unsent form when its Account signs out instead of keeping it shown read-only', async () => {
  const { getServerProfileById, resolveServerProfileScopeIdForIdentifier } = await import('@/sync/domains/server/serverProfiles');
  const { t } = await import('@/text');
  const { screen, serverId } = await mount({ pane: true });
  try {
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
    const draft = 'A question only this Account may see';
    await act(async () => screen.changeTextByTestId('second-opinion.question', draft));
    const profile = getServerProfileById(serverId)!;
    await act(async () => {
      await TokenStorage.removeCredentialsForServerUrl(profile.serverUrl, { serverId: resolveServerProfileScopeIdForIdentifier(profile.id) });
    });
    await vi.waitFor(() => expect(screen.getTextContent()).toContain(t('session.collaboration.discussion.bindingUnavailable')));
    expect(screen.findByTestId('second-opinion.question')).toBeNull();
    expect(screen.getTextContent()).not.toContain(draft);
  } finally { await screen.unmount(); }
});

it('never shows one Account\'s unsent question to a different Account, during the recheck or after it', async () => {
  const { screen, serverId } = await mount({ pane: true });
  const release = createDeferred<void>();
  const originalRead = TokenStorage.getCredentialsForServerUrl.bind(TokenStorage);
  const reader = vi.spyOn(TokenStorage, 'getCredentialsForServerUrl').mockImplementation(async (...args) => {
    if (args[1]?.serverId === serverId) await release.promise;
    return originalRead(...args);
  });
  try {
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
    const draft = 'A question only the first Account may see';
    await act(async () => screen.changeTextByTestId('second-opinion.question', draft));
    await act(async () => { void boundary.switchAccount(serverId, 'another-account'); });
    await act(async () => release.resolve());
    await vi.waitFor(() => expect(boundary.accountId(serverId)).toBe('another-account'));
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.question')).not.toBeNull());
    expect(screen.findByTestId('second-opinion.question')?.props.value).not.toBe(draft);
    expect(screen.getTextContent()).not.toContain(draft);
  } finally {
    release.resolve(); reader.mockRestore(); await screen.unmount();
  }
});

it('withdraws hidden detail work on Session and Machine arrivals and reopens with current choices and the draft', async () => {
  const { screen, serverId, previewPath, setActive, commits } = await mount({ pane: true });
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  await act(async () => screen.changeTextByTestId('second-opinion.question', 'Retain the hidden draft'));
  await act(async () => setActive(false));
  const before = commits();
  const previews = boundary.http.requestsFor(previewPath).length;
  await act(async () => {
    storage.setState({ machineListByServerId: { ...storage.getState().machineListByServerId,
      [serverId]: Array.from({ length: 120 }, (_, index) => createMachineFixture({ id: `new-machine-${index}` })) } });
    boundary.setRows(serverId, Array.from({ length: 1000 }, (_, index) => `new-session-${index}`));
    const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
    publishHomeAccountChange(serverId, ['new-session-0'], { sessionListQueryAffects: true });
  });
  await act(async () => {});
  expect(commits() - before).toBe(0);
  expect(boundary.http.requestsFor(previewPath)).toHaveLength(previews);
  await act(async () => setActive(true));
  const { SelectionList } = await import('@/components/ui/selectionList');
  const choices = () => screen.findAllByType(SelectionList).find(node => node.props.testID === 'contextual-start-who')!
    .props.rootStep.sections.flatMap((section: { options?: readonly { id: string }[] }) => section.options ?? []).map((option: { id: string }) => option.id);
  // Machines are reached through Add an agent, which opens on a current Machine.
  await vi.waitFor(() => expect(choices()).toContain('who:add-agent'));
  await vi.waitFor(() => expect(choices()).toContain('session:new-session-0'));
  expect(screen.findByTestId('second-opinion.question')?.props.value).toBe('Retain the hidden draft');
  await screen.unmount();
});

it('keeps an Ask in flight while hidden and stops detail work after completion', async () => {
  const { screen, serverId, setActive, commits } = await mount({ pane: true });
  const thread = answerDiscussionThreadForTests(boundary.http, serverId, { accountId: boundary.accountId(serverId), loseCreate: false, loseFirstRejoin: false });
  boundary.http.answer(serverId, 'POST /v1/discussions/committed-thread/participants/invite', { body: {
    discussionId: 'committed-thread', ownerAccountId: boundary.accountId(serverId), access: 'owner', grants: [], changed: true,
  } });
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  const release = createDeferred<void>();
  setRuntimeFetch(async (url, init) => {
    if (String(url).endsWith('/v1/discussions') && init?.method === 'POST') await release.promise;
    return boundary.http.request(url, init);
  });
  try {
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
    await act(async () => screen.pressByTestId('second-opinion.ask'));
    await vi.waitFor(() => expect(screen.findAllByType(RoundButton).find(button => button.props.testID === 'second-opinion.ask')?.props.loading).toBe(true));
    await act(async () => setActive(false));
    await act(async () => release.resolve());
    await vi.waitFor(() => expect(sourcePane.scopeState?.details.tabs.map(tab => tab.kind)).toEqual(['discussion']));
    await act(async () => setActive(true));
    const previews = boundary.http.requestsFor('/v1/discussions/second-opinion/preview').length;
    await act(async () => storage.setState({ machineListByServerId: { ...storage.getState().machineListByServerId,
      [serverId]: [createMachineFixture({ id: 'after-completion' })] } }));
    expect(screen.findByTestId('contextual-start-composer')).toBeNull();
    expect(boundary.http.requestsFor('/v1/discussions/second-opinion/preview')).toHaveLength(previews);
    expect(boundary.http.requestsFor('/v1/discussions').filter(request => request.input != null)).toHaveLength(1);
    expect(thread.messages).toHaveLength(2);
  } finally {
    release.resolve(); await screen.unmount();
  }
});

it('adds an agent in place on this Session\'s Machine and folder, keeps its row through Change and cancel, and creates only on explicit Ask', async () => {
  // The answer's own Session is held, as it is whenever its answer is open.
  const { screen, serverId, previewPath } = await mount({ sheet: true });
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  // Only what exists is listed: no default "new session on a Machine" rows (owner R2.1).
  expect(whoOptionIds(screen).some(id => id.startsWith('discussion-invite-model-') || id.startsWith('model:'))).toBe(false);
  expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
  await screen.pressByTestIdAsync('contextual-start-add-agent');
  await vi.waitFor(() => expect(screen.findAllByType(SessionServerStartDraftRecipeEditor)).toHaveLength(1));
  expect(screen.findByType(SessionServerStartDraftRecipeEditor).props).toMatchObject({
    target: { machineId: 'review-machine' }, seed: { directory: '/work' } });
  // Machine and folder are New Session's two chips and pickers (owner 2026-11-12), on the consumer's place.
  expect(screen.findAllByType(SessionPlacementChips).filter(chips => chips.props.serverId === serverId
    && chips.props.path === '/work')).toHaveLength(1);
  // The genuine presentation boundary returns the ordinary author's strict draft. It never allocates a Session.
  const draft = SessionServerStartSpawnDraftV1Schema.parse({ executionTarget: { serverId, machineId: 'review-machine' },
    directory: { kind: 'path', path: '/work' }, permissionMode: 'read-only', title: 'Migration reviewer',
    agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } });
  await act(async () => screen.findByType(SessionServerStartDraftRecipeEditor).props.onResolve(draft));
  await vi.waitFor(() => expect(boundary.http.requestsFor(previewPath)).toHaveLength(1));
  const previewInput = boundary.http.requestsFor(previewPath)[0]!.input as { reviewers: Array<{ selection: unknown; participantSlotId: string }> };
  expect(previewInput.reviewers).toEqual([{ selection: { kind: 'model', launch: expect.objectContaining({
    executionTarget: draft.executionTarget, permissionMode: 'read-only',
  }) }, participantSlotId: expect.any(String) }]);
  await screen.pressByTestIdAsync('second-opinion.change-model');
  expect(screen.findByType(SessionServerStartDraftRecipeEditor).props.seed.existingDraft).toMatchObject({ title: 'Migration reviewer' });
  await screen.pressByTestIdAsync('participant-recipe-cancel');
  expect(boundary.http.requestsFor(previewPath)).toHaveLength(1);
  expect(screen.getTextContent()).toContain('Migration reviewer');
  expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
  expect(boundary.http.requests.some(request => request.path.includes('/participants/invite'))).toBe(false);
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  await screen.pressByTestIdAsync('second-opinion.ask');
  await vi.waitFor(() => expect(boundary.http.requestsFor('/v1/discussions').length).toBeGreaterThan(0));
  const allPreviews = boundary.http.requestsFor(previewPath).map(request => request.input as { reviewers: unknown });
  expect(allPreviews.every(request => JSON.stringify(request.reviewers) === JSON.stringify(previewInput.reviewers))).toBe(true);
  await screen.unmount();
});

it('opens ready to ask the first suitable one, and asks somebody else instead once the person chooses', async () => {
  const { screen, previewPath } = await mount({ pane: true, suggestion: 'pending' });
  const chosen = () => (boundary.http.requestsFor(previewPath).at(-1)?.input as { reviewers: Array<{ selection: unknown }> } | undefined)?.reviewers.map(reviewer => reviewer.selection);
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  expect(chosen()).toEqual([expect.objectContaining({ kind: 'agent', choice: expect.objectContaining({ kind: 'preset' }) })]);
  expect(screen.findByTestId('second-opinion.question')).not.toBeNull();
  expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
  // Naming somebody means them, not both: two are Fresh opinions only when the person chose two.
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await vi.waitFor(() => expect(chosen()).toEqual([expect.objectContaining({ kind: 'session' })]));
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  // Taking the last one back leaves nobody; the start never chooses again by itself.
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(true));
  await screen.unmount();
});

it.each([
  ['a computer that is on when this Session\'s own is off', { 'review-machine': 'off', 'a-spare': 'off', 'z-laptop': 'on' }, 'z-laptop'],
  ['no new one while no computer is on', { 'review-machine': 'off', 'a-spare': 'off' }, null],
] as const)('preselects %s', async (_case, machines, machineId) => {
  const { screen, serverId, previewPath } = await mount({ sheet: true, suggestion: 'pending', machines });
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  if (machineId) {
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
    const { reviewers } = boundary.http.requestsFor(previewPath).at(-1)!.input as { reviewers: unknown[] };
    expect(reviewers).toEqual([expect.objectContaining({ selection: expect.objectContaining({ kind: 'agent',
      placement: { executionTarget: { serverId, machineId }, directory: { kind: 'managed' } } }) })]);
  } else {
    // The saved choices are there to pick; none is picked for the person. (Where a listed Session runs isn't known here.)
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewers-more')).not.toBeNull());
    await screen.pressByTestIdAsync('second-opinion.reviewers-more');
    await vi.waitFor(() => expect(screen.findAllByType(ListOptionPressable)
      .some(tile => String(tile.props.testID).startsWith('start-as-row:preset:'))).toBe(true));
    const kinds = boundary.http.requestsFor(previewPath)
      .flatMap(request => (request.input as { reviewers: Array<{ selection: { kind: string } }> }).reviewers.map(reviewer => reviewer.selection.kind));
    expect(kinds).not.toContain('agent');
  }
  await screen.unmount();
});

it('asks a saved Preset on this Session\'s Machine and folder, and takes it back with a second press', async () => {
  const { screen, serverId, previewPath } = await mount({ sheet: true });
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewers-more')).not.toBeNull());
  await screen.pressByTestIdAsync('second-opinion.reviewers-more');
  await vi.waitFor(() => expect(screen.findByTestId('contextual-start-who-filter:preset')).not.toBeNull());
  await screen.pressByTestIdAsync('contextual-start-who-filter:preset');
  await screen.pressByTestIdAsync('start-as-row:preset:builtin:work');
  await vi.waitFor(() => expect(boundary.http.requestsFor(previewPath)).toHaveLength(1));
  const selection = { kind: 'agent', choice: { kind: 'preset', presetId: 'builtin:work', presetName: expect.any(String) },
    placement: { executionTarget: { serverId, machineId: 'review-machine' }, directory: { kind: 'path', path: '/work' } } };
  const { reviewers } = boundary.http.requestsFor(previewPath)[0]!.input as { reviewers: Array<{ selection: unknown; participantSlotId: string }> };
  expect(reviewers).toEqual([{ selection, participantSlotId: expect.any(String) }]);
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
  await screen.pressByTestIdAsync('start-as-row:preset:builtin:work');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(true));
  await screen.unmount();
});

it('lists existing Sessions under their kind heading, with Add an agent as the last row', async () => {
  const { screen } = await mount();
  const { t } = await import('@/text');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  // Opened whole, the rows sit under their kind's heading (owner ruling F17), so the fact line is the row's own fact.
  await screen.pressByTestIdAsync('second-opinion.reviewers-more');
  expect(whoSectionTitle(screen, 'session:reviewer-session')).toBe(t('session.collaboration.discussion.manage.sessionsGroup'));
  expect(whoOptionIds(screen).at(-1)).toBe('who:add-agent');
  await screen.unmount();
});

it('lists a Bot after Sessions with the Bot chip and previews its ordinary Session identity', async () => {
  const { screen, serverId, previewPath } = await mount();
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:unopened-session')).not.toBeNull());
  await act(async () => storage.getState().applySessions([createSessionFixture({ id: 'unopened-session', serverId,
    encryptionMode: 'plain', seq: 2, metadataVersion: 2, access: createSessionAccessFixture('owner'),
    metadata: { bot: { kind: 'bot' }, name: 'Release bot', machineId: 'review-machine', host: 'laptop', path: '/work', flavor: 'codex' },
  })]));
  await screen.pressByTestIdAsync('second-opinion.reviewers-more');
  const rows = () => whoOptionIds(screen).filter(id => id.startsWith('session:'));
  // The real listing owner may already have hydrated its next page. Every Session still precedes this Bot.
  expect(rows()).toContain('session:reviewer-session');
  await vi.waitFor(() => expect(rows().at(-1)).toBe('session:unopened-session'));
  expect(whoSectionTitle(screen, 'session:unopened-session')).toBe((await import('@/text')).t('bots.title'));
  await screen.pressByTestIdAsync('second-opinion.reviewer:unopened-session');
  await vi.waitFor(() => expect(boundary.http.requestsFor(previewPath)).toHaveLength(1));
  const { SelectionList } = await import('@/components/ui/selectionList');
  expect(screen.findAllByType(SelectionList).find(node => node.props.testID === 'contextual-start-who')?.props.selection)
    .toEqual({ kind: 'multiple', selectedIds: new Set(['session:unopened-session']) });
  expect(boundary.http.requestsFor(previewPath)[0]!.input).toMatchObject({ reviewers: [{ selection: {
    kind: 'session', session: { serverId, sessionId: 'unopened-session' },
  } }] });
  expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
  await screen.unmount();
});

it('demands only the highlighted Session readiness and asks two reviewers as Fresh opinions where Workflows run', async () => {
  const { screen, previewPath } = await mount();
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  expect(screen.findByTestId('second-opinion.reviewer:source-session')).toBeNull();
  // Compact lists open display metadata through the batch owner. Only a highlighted row
  // additionally demands fresh readiness; another listed Session must issue no extra read.
  const readsFor = (sessionId: string) => boundary.http.requests.filter(request =>
    request.path.split('?')[0] === `/v2/sessions/${sessionId}`).length;
  const reviewerReads = readsFor('reviewer-session');
  const unopenedReads = readsFor('unopened-session');
  const row = screen.findAllByTestId('second-opinion.reviewer:reviewer-session').find(node => typeof node.props.onHoverIn === 'function');
  if (!row) throw new Error('Expected the shared readiness hover boundary');
  await act(async () => row.props.onHoverIn());
  await vi.waitFor(() => expect(readsFor('reviewer-session')).toBeGreaterThan(reviewerReads));
  expect(readsFor('unopened-session')).toBe(unopenedReads);
  expect(boundary.http.requests.some(request => request.path.split('?')[0] === '/v1/sessions/unopened-session/turns')).toBe(false);
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await vi.waitFor(() => expect(boundary.http.requestsFor(previewPath)).toHaveLength(1));
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  await screen.pressByTestIdAsync('second-opinion.reviewer:unopened-session');
  await vi.waitFor(() => expect(boundary.http.requestsFor(previewPath)).toHaveLength(2));
  const { t } = await import('@/text');
  const ask = () => screen.findByTestId('second-opinion.ask');
  await vi.waitFor(() => expect(ask()?.props.disabled).toBe(false));
  expect(screen.getTextContent()).toContain(t('session.collaboration.discussion.secondOpinion.askFreshOpinions', { count: 2 }));
  expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
  await screen.pressByTestIdAsync('second-opinion.ask');
  // The Machine and folder Discussion Workflows run in is the multi-reviewer placement: without it the
  // composed Action refuses before any grant or create, so reaching create proves it travelled.
  await vi.waitFor(() => expect(boundary.http.requestsFor('/v1/discussions').length).toBeGreaterThan(0));
  expect(screen.findAllByType(SurfaceStateCard).some(card => card.props.diagnosticCode === 'target_unavailable')).toBe(false);
  await screen.unmount();
});

it('sends the guest’s Fresh opinions as one Workflow on the selected shared computer', async () => {
  const { screen, serverId, previewPath } = await mount({ sharedWorkflow: true, approvalReview: true, machines: { 'review-machine': 'on' } });
  const accountId = boundary.accountId(serverId);
  answerDiscussionThreadForTests(boundary.http, serverId, { accountId, loseCreate: false, loseFirstRejoin: false });
  boundary.http.answer(serverId, 'POST /v1/discussions/committed-thread/participants/invite', { body: {
    discussionId: 'committed-thread', ownerAccountId: accountId, access: 'owner', grants: [], changed: true,
  } });
  const custodian = { accountId: 'machine-owner', displayName: 'Machine owner' };
  const access = { custodian, role: 'use', resourceMode: 'plain', accessState: 'ready', sessionStart: 'scoped' } as const;
  const machine = { ...createPlainSharedMachineRowFixture({ id: 'review-machine', custodianAccountId: custodian.accountId,
    machine: createMachineFixture({ id: 'review-machine', active: true, activeAt: Date.now(),
      installationPublicKey: await servedMachineActionRelayInstallationPublicKey() }) }), access, accessClass: 'full' };
  boundary.http.answer(serverId, '/v1/machines', { body: [machine] });
  boundary.http.answer(serverId, '/v1/machines/review-machine', { body: { machine } });
  boundary.http.answer(serverId, 'POST /v1/machines/read-batch', { select: async input => ({
    body: await createMachineReadBatchResponseFixture(input, id => id === machine.id ? machine : null).json(),
  }) });
  boundary.http.answer(serverId, 'GET /v1/machines/review-machine/access', { body: {
    machineId: machine.id, custodian, access: { ...access, effectiveAccessClass: 'full' },
    canManage: false, grants: [], ownDirectGrant: true, ownAccessSources: [],
  } });
  const mintPath = '/v1/actions/workflow.run.start/execution-authorization';
  boundary.http.answer(serverId, mintPath, { status: 409, body: { error: 'invalid_request', code: 'target_unavailable' } });
  const firstReviewer = 'second-opinion.reviewer:reviewer-session';
  await vi.waitFor(() => expect(screen.findByTestId(firstReviewer), JSON.stringify({
    visible: screen.getTextContent(), requests: boundary.http.requests.map(request => request.path),
  })).not.toBeNull());
  if (!chosenReviewerTiles(screen).some(tile => tile.props.testID === firstReviewer)) {
    await screen.pressByTestIdAsync(firstReviewer);
  }
  await vi.waitFor(() => expect(boundary.http.requestsFor(previewPath)).toHaveLength(1));
  await screen.pressByTestIdAsync('second-opinion.reviewer:unopened-session');
  await vi.waitFor(() => expect(boundary.http.requestsFor(previewPath)).toHaveLength(2));
  const places = screen.findAllByType(WorkflowProjectTargetControl)
    .flatMap(control => control.props.onChange ? [control.props.onChange] : []);
  expect(places.length).toBeGreaterThan(0);
  await act(async () => { for (const choose of new Set(places)) choose({ machineId: machine.id, directory: '/work' }); });
  const button = () => screen.findAllByType(RoundButton).find(button => button.props.testID === 'second-opinion.ask'
    && !button.props.disabled);
  await vi.waitFor(() => expect(button(), JSON.stringify({
    visible: screen.getTextContent(), targets: screen.findAllByType(WorkflowProjectTargetControl).map(control => control.props.target),
    requests: boundary.http.requests.slice(-20).map(request => request.path),
  })).toBeDefined());
  await act(async () => { await button()!.props.action(); });
  await vi.waitFor(() => expect(boundary.http.requestsFor(mintPath), JSON.stringify({
    requests: boundary.http.requests.slice(-12).map(request => request.path),
    codes: screen.findAllByType(SurfaceStateCard).map(card => card.props.diagnosticCode),
  })).toHaveLength(1));
  expect(ExternalActionExecutionAuthorizationRequestV1Schema.parse(boundary.http.requestsFor(mintPath)[0]!.input))
    .toMatchObject({ workflowRequesterConfirmation: {
      runId: expect.any(String), inputDigest: expect.any(String),
      requesterDisclosure: { custodianAccountId: custodian.accountId, effectiveAccessClass: 'full' },
    } });
  await screen.unmount();
});

it('keeps Fresh opinions from asking until it knows where to run, and surfaces the typed refusal', async () => {
  const { screen, serverId, previewPath } = await mount();
  storage.setState({ machineListByServerId: { ...storage.getState().machineListByServerId, [serverId]: [] } });
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await vi.waitFor(() => expect(boundary.http.requestsFor(previewPath)).toHaveLength(1));
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  await screen.pressByTestIdAsync('second-opinion.reviewer:unopened-session');
  await vi.waitFor(() => expect(boundary.http.requestsFor(previewPath)).toHaveLength(2));
  expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(true);
  expect(screen.findByTestId('second-opinion-machine-row')).not.toBeNull();
  // The controller boundary: a multi-reviewer Ask with no placement returns the Action's typed refusal.
  const { createDiscussionSecondOpinionController } = await import('./discussionSecondOpinionController');
  const controller = createDiscussionSecondOpinionController({ scope: { serverId, accountId: boundary.accountId(serverId) },
    availability: 'available', source: { kind: 'session', message: { kind: 'session',
      session: { serverId, sessionId: 'source-session' }, messageId: 'committed-answer' } },
    draft: { title: 'Second opinion', question: 'Is this right?', reviewers: [
      { selection: { kind: 'session', session: { serverId, sessionId: 'reviewer-session' } } },
      { selection: { kind: 'session', session: { serverId, sessionId: 'unopened-session' } } }] } });
  await controller.preview();
  const refused = await controller.ask({ project: null });
  // The owner's typed refusal passes through with the Action's request ID for diagnosis (`discussionClientFailure`).
  expect(refused).toEqual({ kind: 'failed', errorCode: 'target_unavailable', requestId: expect.any(String) });
  expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
  await screen.unmount();
});

it('retains the actual preview refusal code on the shared sheet error state', async () => {
  const { screen, serverId, previewPath } = await mount();
  boundary.http.answer(serverId, `POST ${previewPath}`, {
    status: 403, body: { error: 'discussion_access_forbidden' },
  });
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.failed')).not.toBeNull());
  await expectDiagnostic(screen, 'failed', 'discussion_access_forbidden');
  expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
  expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(true);
  await screen.unmount();
});

it('retains the actual failed start code when the sheet holds partial progress', async () => {
  const { screen, serverId } = await mount();
  boundary.http.answer(serverId, 'POST /v1/discussions', {
    status: 403, body: { error: 'discussion_access_forbidden' },
  });
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  await screen.pressByTestIdAsync('second-opinion.ask');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.pending')).not.toBeNull());
  await expectDiagnostic(screen, 'pending', 'discussion_access_forbidden');
  await screen.unmount();
});

it('says beside its button why the ask stopped, and asks another reviewer in the same Discussion', async () => {
  const { screen, serverId } = await mount({ sheet: true });
  const thread = answerDiscussionThreadForTests(boundary.http, serverId, { accountId: boundary.accountId(serverId), loseCreate: false, loseFirstRejoin: false });
  boundary.http.answer(serverId, 'POST /v1/discussions/committed-thread/participants/invite', { select: input =>
    JSON.stringify(input).includes('reviewer-session') ? { status: 403, body: { error: 'discussion_access_forbidden' } }
      : { body: { discussionId: 'committed-thread', ownerAccountId: boundary.accountId(serverId), access: 'owner', grants: [], changed: true } } });
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  const button = () => screen.findAllByType(RoundButton).find(candidate => candidate.props.testID === 'second-opinion.ask')!.props.title;
  expect(button()).toBe(t('session.collaboration.discussion.secondOpinion.ask'));
  await screen.pressByTestIdAsync('second-opinion.ask');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.pending')).not.toBeNull());
  // In the pinned end of the form, in words, and never behind the scroll.
  const notice = screen.findByTestId('second-opinion.notice')!;
  expect(notice.findAllByType(SurfaceStateCard)[0]!.props.title).toBe(t('errors.permissionDenied'));
  expect(button()).toBe(t('session.collaboration.discussion.retry'));
  expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false);
  // The choices are open again; another one makes it an ordinary ask.
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await screen.pressByTestIdAsync('second-opinion.reviewer:unopened-session');
  expect(screen.findByTestId('second-opinion.pending')).toBeNull();
  expect(button()).toBe(t('session.collaboration.discussion.secondOpinion.ask'));
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  await screen.pressByTestIdAsync('second-opinion.ask');
  await vi.waitFor(() => expect(thread.messages).toHaveLength(2));
  expect(new Set(boundary.http.requestsFor('/v1/discussions').filter(request => request.input != null)
    .map(request => DiscussionCreateRequestV1Schema.parse(request.input).creationLocalId)).size).toBe(1);
  await screen.unmount();
});

it.each([
  ['agent_signed_out', { ok: false, errorCode: 'agent_signed_out', error: 'agent_signed_out',
    details: { type: 'error', code: 'agent_signed_out', retryable: false, agentId: 'claude' } },
    () => `${t('machineAgents.spawnSignedOut', { agent: 'Claude', machine: 'Review computer' })} ${t('machineAgents.signInOrSwitchMachine', { agent: 'Claude' })}`, true],
  ['target_unavailable', { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable',
    details: { reason: 'machine_installation_missing', requiredFact: 'machine_installation', remedy: 'register_machine' } }, null, false],
] as const)('words the refusal of a reviewer that could not start (%s) and leads to its repair', async (errorCode, failure, words, signIn) => {
  await setUpBoundary();
  const { SecondOpinionNotice } = await import('./DiscussionSecondOpinionSheet');
  const serverId = boundary.serverIds[1]!;
  storage.setState({ machineListByServerId: { ...storage.getState().machineListByServerId, [serverId]: [createMachineFixture({ id: 'review-machine',
    metadata: { ...createMachineFixture().metadata!, displayName: 'Review computer' } })] } });
  const outcome = { kind: 'succeeded' as const, value: { status: 'pending' as const, stage: 'invite' as const, errorCode, failure, grantedAccountIds: [] } };
  const screen = await renderScreen(<SecondOpinionNotice serverId={serverId} working={false} result={{ operation: 'second_opinion', outcome }}
    reviewers={[{ kind: 'agent', choice: { kind: 'preset', presetId: 'builtin:work', presetName: 'Code' },
      placement: { executionTarget: { serverId, machineId: 'review-machine' }, directory: { kind: 'managed' } } }]} />);
  const card = screen.findByType(SurfaceStateCard).props;
  if (words) expect(card.title).toBe(words());
  else expect(card.title).not.toBe(t('session.collaboration.discussion.secondOpinion.failed'));
  expect(card.title).not.toContain(errorCode);
  expect(card.action?.label).toBe(signIn ? t('machineAgents.actionSignIn') : undefined);
  await screen.unmount();
});

it('uses newly available sharing on the same mounted sheet without losing question or reviewer selection', async () => {
  const { screen, serverId, previewPath } = await mount({ sharingEnabled: false });
  const question = 'Keep this edited question';
  act(() => screen.changeTextByTestId('second-opinion.question', question));
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await expectDiagnostic(screen, 'failed', 'unsupported_action');
  expect(boundary.http.requestsFor(previewPath)).toHaveLength(0);
  const selected = () => screen.findAllByType(ListOptionPressable).find(tile => tile.props.testID === 'second-opinion.reviewer:reviewer-session');
  expect(selected()?.props.accessibilityState?.checked).toBe(true);
  // A new canonical feature snapshot, without closing/reopening the Home or draft.
  await act(async () => setSharing(serverId, true));
  expect(screen.findByTestId('second-opinion.question')?.props.value).toBe(question);
  expect(selected()?.props.accessibilityState?.checked).toBe(true);
  await vi.waitFor(() => expect(boundary.http.requestsFor(previewPath)).toHaveLength(1));
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  await screen.pressByTestIdAsync('second-opinion.ask');
  await vi.waitFor(() => expect(boundary.http.requestsFor('/v1/discussions').length).toBeGreaterThan(0));
  const previewInput = boundary.http.requestsFor(previewPath)[0]!.input as { reviewers: unknown[] };
  expect(previewInput.reviewers).toEqual([{ selection: { kind: 'session', session: { serverId, sessionId: 'reviewer-session' } } }]);
  expect(screen.findByTestId('second-opinion.question')?.props.value).toBe(question);
  await screen.unmount();
});

it('lets a retained Discuss draft preview, create and retry with the same identities after sharing changes', async () => {
  const { screen, serverId, previewPath } = await mount({ sharingEnabled: false, intent: 'discuss' });
  const thread = answerDiscussionThreadForTests(boundary.http, serverId, { accountId: boundary.accountId(serverId),
    loseCreate: true, loseFirstRejoin: false });
  await expectDiagnostic(screen, 'failed', 'unsupported_action');
  expect(boundary.http.requestsFor(previewPath)).toHaveLength(0);
  await act(async () => setSharing(serverId, true));
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  await screen.pressByTestIdAsync('second-opinion.ask');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.failed')).not.toBeNull());
  expect(thread.stored()?.firstMessage.content).toEqual({ t: 'plain', v: { v: 1, parts: [{ t: 'text', text: 'The source answer.' }] } });
  const creates = () => boundary.http.requestsFor('/v1/discussions').filter(request => request.input != null)
    .map(request => DiscussionCreateRequestV1Schema.parse(request.input));
  const original = creates()[0]!;
  await act(async () => setSharing(serverId, false));
  await act(async () => setSharing(serverId, true));
  expect(screen.findAllByType(RoundButton).find(button => button.props.testID === 'second-opinion.ask')?.props.title).toBe(t('session.collaboration.discussion.retry'));
  await screen.pressByTestIdAsync('second-opinion.ask');
  await vi.waitFor(() => expect(sourcePane.scopeState?.details.tabs.map(tab => tab.kind)).toEqual(['discussion']));
  expect(creates()).toHaveLength(2);
  expect(creates().every(request => request.creationLocalId === original.creationLocalId
    && request.firstMessage.localId === original.firstMessage.localId)).toBe(true);
  expect(thread.messages).toHaveLength(1);
  expect(sourcePane.scopeState?.details.tabs).toEqual([expect.objectContaining({
    resource: { kind: 'discussion', target: { kind: 'discussion', address: { serverId, sessionId: 'source-session' },
      discussionId: thread.stored()!.discussion.id, messageId: thread.messages[0]!.id } },
  })]);
  await screen.unmount();
});

it('keeps an unavailable sheet closed when another Home publishes sharing enabled', async () => {
  const { screen, previewPath } = await mount({ sharingEnabled: false });
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await expectDiagnostic(screen, 'failed', 'unsupported_action');
  await act(async () => setSharing(boundary.serverIds[2]!, true));
  expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(true);
  expect(boundary.http.requestsFor(previewPath)).toHaveLength(0);
  expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
  await screen.unmount();
});

it('recovers after availability changes during a pending preview without replacing the selected reviewer', async () => {
  const { screen, serverId, previewPath } = await mount();
  const release = createDeferred<void>();
  let pending = true;
  boundary.http.answer(serverId, `POST ${previewPath}`, { select: input => {
    if (pending) return { respondAfter: release.promise, status: 503, body: { error: 'unsupported_action' } };
    const request = input as { source: unknown; reviewers: Array<{ selection: unknown }> };
    return { body: { ok: true, value: DiscussionSecondOpinionPreviewV1Schema.parse({ source: request.source,
      sourceAudienceAccountIds: [boundary.accountId(serverId)], sourceContentReady: true,
      discussionAudienceAccountIds: [boundary.accountId(serverId)], missingDiscussionSourceAccountIds: [],
      discussionDisclosure: { ok: true }, canGrantSource: true, reviewers: request.reviewers.map(reviewer => ({
        ...reviewer, sourceAccess: 'read', runtimeAccountId: boundary.accountId(serverId),
        audienceAccountIds: [boundary.accountId(serverId)], missingSourceAccountIds: [], canGrantSource: true, disclosure: { ok: true },
      })) }) } };
  } });
  try {
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
    await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
    await vi.waitFor(() => expect(boundary.http.requestsFor(previewPath)).toHaveLength(1));
    await act(async () => setSharing(serverId, false));
    pending = false;
    await act(async () => setSharing(serverId, true));
    expect(boundary.http.requestsFor(previewPath)).toHaveLength(1);
    expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(true);
    await act(async () => release.resolve());
    await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
    expect(boundary.http.requestsFor(previewPath)).toHaveLength(2);
    const inputs = boundary.http.requestsFor(previewPath).map(request => request.input);
    expect(inputs[1]).toEqual(inputs[0]);
    await act(async () => setSharing(serverId, true));
    expect(boundary.http.requestsFor(previewPath)).toHaveLength(2);
    expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
  } finally {
    release.resolve();
    await screen.unmount();
  }
});

it('refuses an already previewed Ask when sharing becomes disabled on its Home', async () => {
  const { screen, serverId, previewPath } = await mount();
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  const previews = boundary.http.requestsFor(previewPath).length;
  await act(async () => setSharing(serverId, false));
  await screen.pressByTestIdAsync('second-opinion.ask');
  await expectDiagnostic(screen, 'failed', 'unsupported_action');
  expect(boundary.http.requestsFor(previewPath)).toHaveLength(previews);
  expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
  await screen.unmount();
});

it('does not let a retained Ask use a replacement Account on the same Home', async () => {
  const { screen, serverId } = await mount();
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  const action = screen.findAllByType(RoundButton).find(button => button.props.testID === 'second-opinion.ask')?.props.action;
  expect(typeof action).toBe('function');
  await act(async () => { await boundary.switchAccount(serverId, 'replacement-account'); });
  await act(async () => { await action(); });
  expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
  await screen.unmount();
});

it('rechecks source access before creating from a previously successful preview', async () => {
  const { screen, serverId, previewPath } = await mount();
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.reviewer:reviewer-session')).not.toBeNull());
  await screen.pressByTestIdAsync('second-opinion.reviewer:reviewer-session');
  await vi.waitFor(() => expect(screen.findByTestId('second-opinion.ask')?.props.disabled).toBe(false));
  boundary.http.answer(serverId, `POST ${previewPath}`, { status: 403, body: { error: 'discussion_access_forbidden' } });
  await screen.pressByTestIdAsync('second-opinion.ask');
  await expectDiagnostic(screen, 'pending', 'discussion_access_forbidden');
  expect(boundary.http.requestsFor('/v1/discussions')).toHaveLength(0);
  await screen.unmount();
});
