// @vitest-environment jsdom
import * as React from 'react';
import { createDeploymentReadControllerV1, type DeploymentReadTransportV1 } from '@happier-dev/deployments';
import type { EnvironmentSecretBindingV1 } from '@happier-dev/deployments/contracts/v1';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createDeploymentEnvironmentDetailV1 } from '@happier-dev/deployments/testing/v1';
import { createDeploymentSecretVariableBindingV1 } from '@happier-dev/deployment-protocol/testing/v1';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { act, renderScreen, standardCleanup } from '@/dev/testkit';
import { createMachineFixture, createMachineMetadataFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { publishMachineInventoryForTest } from '@/dev/testkit/harness/machinePresence';
import { measureMountedCollections } from '@/dev/testkit/render/renderInCollectionLayout';
import { createSecretSettingsTestHarness } from '@/components/settings/secrets/secretSettingsTestHarness';
import { installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { serveActionHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { resetSavedSecretCatalogEngineForTests, refreshSavedSecretCatalog } from '@/sync/engine/settings/savedSecretCatalogEngine';
import { getSavedSecretCatalogSnapshot, resetSavedSecretCatalogSnapshotsForTests } from '@/sync/store/settings/savedSecretCatalogSnapshot';
import { resetTeamActionClientForTests } from '@/sync/ops/teams/teamActionClient';
import { settingsParse } from '@/sync/domains/settings/settings';
import { SETTINGS_ROUTES } from '@/components/settings/catalog/routes';
import { buildCredentialsSecretRoute } from '@/components/settings/connectedServices/collection/connectedServicesCollectionRoutes';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { ListPresentationProvider } from '@/components/ui/lists/listPresentation';
import { t } from '@/text';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import type { VariableReferenceEnvironments } from './DeploymentVariablesPanel';
import { deploymentEnvironmentRoute } from './deploymentNavigation';
import type { EnvironmentBindingsCommit } from './useEnvironmentSecretBindingsDraft';

vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock());
vi.mock('react-native-unistyles', async () => (await import('@/dev/testkit/mocks/unistyles')).createUnistylesMock());
vi.mock('@expo/vector-icons', async () => (await import('@/dev/testkit/mocks/icons')).createExpoVectorIconsMock());
vi.mock('expo-router/build/react-navigation/native/index', async () => (await import('@/dev/testkit/mocks/reactNavigation')).createReactNavigationNativeMock());
const routing = await vi.hoisted(async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock());
vi.mock('expo-router', () => routing.module);
vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock({ renderCustomModals: true }).module);
// Test Renderer paints the real menu inline at the external DOM renderer boundary.
vi.mock('@/utils/web/reactDomCjs', async () => (await import('@/dev/testkit/mocks/reactDomCjs')).createReactDomCjsRendererMock());
vi.mock('@/utils/web/radixCjs', async () => (await import('@/dev/testkit/mocks/radixCjs')).createRadixCjsModuleMock());
vi.mock('socket.io-client', async original => (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(original));
installDisconnectedServerSocketBoundary();

let home: Awaited<ReturnType<typeof createSecretSettingsTestHarness>> | null = null;
beforeEach(() => {
  resetSavedSecretCatalogEngineForTests();
  resetSavedSecretCatalogSnapshotsForTests();
  resetTeamActionClientForTests();
  routing.spies.push.mockClear();
});
afterEach(async () => {
  (await import('./inlineAddDraft')).forgetInlineAddDraftsForTest();
  await standardCleanup();
  resetSavedSecretCatalogEngineForTests();
  await home?.dispose();
  home = null;
});

async function mount(phone = true, referenceTargets?: readonly unknown[],
  rotation?: Readonly<{ secretRevisions: readonly unknown[]; onDeploy?: () => void; bindingRevision?: number;
    additionalBindings?: readonly EnvironmentSecretBindingV1[] }>, referenceEnvironments?: VariableReferenceEnvironments,
  reference?: Readonly<{ readEnvironment: DeploymentReadTransportV1['readEnvironment']; setBindings: EnvironmentBindingsCommit }>,
  admission?: Readonly<{ scope?: NonNullable<ReturnType<typeof createDeploymentEnvironmentDetailV1>['secretScope']>;
    teamMember?: boolean; emptyVariables?: boolean; composeDocument?: string; sealedOn?: string; refuseSecrets?: boolean }>) {
  home = await createSecretSettingsTestHarness({ settings: settingsParse({ secrets: [] }),
    ...(admission?.teamMember ? { accountId: 'team-member', mode: 'e2ee' } : {}),
    handleRequest: async (path, init) => {
      if (admission?.refuseSecrets && path.split('?')[0] === '/v1/account/saved-secrets/resources'
        && init?.method && init.method !== 'GET') return Response.json({ error: 'forbidden' }, { status: 403 });
      if (admission?.teamMember && path.split('?')[0] === '/v1/account/saved-secrets/resources'
        && (!init?.method || init.method === 'GET')) return Response.json({ resources: [] });
      if (path === '/v1/account/saved-secrets/resources/activity') return Response.json({ historyEntryId: 'disclosure-entry' });
      return null;
    } });
  const { entry } = await home.addOwnerResource();
  const binding = createDeploymentSecretVariableBindingV1({ name: 'API_KEY', phase: 'runtime', resourceId: 'resource-a',
    resourceRevision: rotation?.bindingRevision ?? 3 });
  const base = createDeploymentEnvironmentDetailV1();
  const detail = { ...base,
    ...(admission?.teamMember ? { environment: { ...base.environment, owner: { kind: 'team' as const, teamId: 'team' },
      capabilities: { ...base.environment.capabilities, role: 'deployer' as const, manage: false, manageBindings: false,
        manageTargets: false, delete: false } } } : {}),
    secretScope: admission?.scope,
    content: { ...base.content, bindings: admission?.emptyVariables ? [] : [binding, ...(rotation?.additionalBindings ?? [])] } };
  const scope = home.scope;
  const controller = reference ? createDeploymentReadControllerV1({ scope, transport: {
    readEnvironment: reference.readEnvironment,
    listEnvironments: async () => ({ ok: true, value: { items: [], nextCursor: null } }),
    listHistory: async () => ({ ok: true, value: { ok: true, items: [], nextCursor: null } }),
    readReceipt: async () => ({ ok: false, failure: { code: 'not_found', retryable: false } }),
  } }) : null;
  const lifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
  const { useEnvironmentSecretBindingsDraft } = await import('./useEnvironmentSecretBindingsDraft');
  const { DeploymentVariablesPanel } = await import('./DeploymentVariablesPanel');
  const { createDeploymentActions } = await import('./deploymentActions');
  const { ModalProvider } = await import('@/modal');
  const actions = createDeploymentActions(lifetime, detail.environment.projectSourceId);
  let readBindings: () => readonly EnvironmentSecretBindingV1[] = () => detail.content.bindings;
  function Page() {
    const draft = useEnvironmentSecretBindingsDraft({ environmentId: detail.environment.id, lifetime,
      snapshot: { status: 'ready', value: detail, failure: null }, setBindings: reference?.setBindings ?? actions.setBindings });
    readBindings = () => draft.editor.rows.map(row => row.binding);
    return <DeploymentVariablesPanel draft={draft} phone={phone} environmentName={() => null} sealedOn={admission?.sealedOn ?? null}
      review={{ pendingId: null, request() {}, open() {} }} environmentId={detail.environment.id} scope={scope} lifetime={lifetime}
      composeDocument={admission?.composeDocument}
      referenceTargets={referenceTargets as never}
      referenceEnvironments={referenceEnvironments}
      domainRead={controller ? { controller, demand: { mounted: true, visible: true, focused: true } } : undefined}
      secretScope={detail.secretScope} secretRevisions={rotation?.secretRevisions as never} onDeploy={rotation?.onDeploy} />;
  }
  const render = () => renderScreen(<ModalProvider><ListPresentationProvider value="page"><Page /></ListPresentationProvider></ModalProvider>, {
    // Test Renderer has no layout engine; this is the platform's measured anchor.
    createNodeMock: element => element.type === 'div' ? document.createElement('div')
      : ({ offsetTop: 0, offsetHeight: 44, scrollTo() {}, getBoundingClientRect: () => new DOMRect(0, 0, 320, 44) }),
  });
  const screen = await render();
  if (!admission?.emptyVariables) await act(async () => refreshSavedSecretCatalog(scope, { includeMaterial: false }));
  await measureMountedCollections(screen);
  // A width change that recomposes the page remounts the panel; `remount` stands for it.
  let current = screen;
  const remount = async () => { await current.unmount(); current = await render(); return current; };
  return { screen, entry, scope, readBindings: () => readBindings(), controller, environmentId: detail.environment.id, remount };
}
const prefix = 'project-deployments.environment.variable.API_KEY';

it('opens an empty Variables editor without loading the Saved Secret catalog', async () => {
  const { screen } = await mount(true, undefined, undefined, undefined, undefined, { emptyVariables: true });
  expect(screen.findByTestId('project-deployments.environment.variables.empty')).not.toBeNull();
  const catalogReads = home!.request.mock.calls.filter(([url, init]) =>
    new URL(String(url)).pathname === '/v1/account/saved-secrets/resources' && (init?.method ?? 'GET') === 'GET');
  expect(catalogReads).toHaveLength(0);
  expect(materialReads()).toBe(0);
});

it('names the values the stored Compose file still needs and offers the first one as a new secret', async () => {
  const { screen } = await mount(true, undefined, undefined, undefined, undefined, { emptyVariables: true, composeDocument: [
    'x-database: &database', '  image: postgres:17', 'services:', '  db:', '    <<: *database', '    environment:',
    '      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}', '      POSTGRES_DB: ${POSTGRES_DB:-app}', '      PRICE: $$5', '      PROJECT: ${COMPOSE_PROJECT_NAME}', ''].join('\n') });
  const unset = 'project-deployments.environment.variables.unset';
  const { AttentionBanner } = await import('@/components/ui/lists/AttentionBanner');
  const notice = () => screen.findAllByType(AttentionBanner).find(node => node.props.testID === unset);
  expect(notice()?.props.title).toBe(t('projects.deployments.editors.composeVariableUnbound', { count: 1 }));
  expect(notice()?.props.details).toEqual(['POSTGRES_PASSWORD']);
  await act(async () => notice()!.props.action.onPress());
  expect(screen.findHostByTestId('project-deployments.environment.variables.add.name')?.props.value).toBe('POSTGRES_PASSWORD');
  // Both fields say what they are, also while they hold text or dots.
  expect(screen.getTextContent()).toContain(t('projects.deployments.columnName'));
  expect(screen.getTextContent()).toContain(t('projects.deployments.sourceValue'));
});

it('says a secret was not saved instead of blaming its valid name', async () => {
  const { screen } = await mount(true, undefined, undefined, undefined, undefined, { emptyVariables: true, refuseSecrets: true,
    composeDocument: 'services:\n  db:\n    image: postgres\n    environment:\n      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}\n' });
  const { AttentionBanner } = await import('@/components/ui/lists/AttentionBanner');
  await act(async () => screen.findAllByType(AttentionBanner)
    .find(node => node.props.testID === 'project-deployments.environment.variables.unset')!.props.action.onPress());
  await act(async () => screen.changeTextByTestId('project-deployments.environment.variables.add.value', 'fixture'));
  await screen.pressByTestIdAsync('project-deployments.environment.variables.add.save');
  await vi.waitFor(() => expect(screen.getTextContent()).toContain(t('projects.deployments.bulkFailed')));
  expect(screen.getTextContent()).not.toContain(t('projects.deployments.variableInvalid'));
});

it('says nothing about a Compose name the Environment already has', async () => {
  const { screen } = await mount(true, undefined, undefined, undefined, undefined,
    { composeDocument: 'services:\n  app:\n    image: app\n    environment: [API_KEY]\n' });
  expect(screen.findByTestId('project-deployments.environment.variables.unset')).toBeNull();
});

it('authors a deployment fact in the shared Variables draft without reading secret material', async () => {
  const { screen, readBindings } = await mount();
  await screen.pressByTestIdAsync('project-deployments.environment.variables.add');
  await vi.waitFor(() => expect(screen.findHostByTestId('project-deployments.environment.variables.add.fact')).not.toBeNull());
  const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
  const menu = screen.findAllByType(DropdownMenu).find(node => node.props.items?.some((item: { id: string }) => item.id === 'fact'))!;
  await act(async () => menu.props.onSelect('fact'));
  await act(async () => screen.changeTextByTestId('project-deployments.environment.variables.add.name', 'PREVIEW_URL'));
  await screen.pressByTestIdAsync('project-deployments.environment.variables.add.save');
  await measureMountedCollections(screen);
  expect(screen.findByTestId('project-deployments.environment.variable.PREVIEW_URL')).not.toBeNull();
  expect(readBindings()).toContainEqual({ purpose: 'variable', name: 'PREVIEW_URL', phase: 'runtime',
    source: { kind: 'deploymentFact', fact: 'primaryUrl' }, grantRef: expect.any(String) });
  expect(materialReads()).toBe(0);
  await screen.unmount();
});
type RowMenu = Readonly<{ secondaryActions: readonly Readonly<{ id: string }>[]; onSecondaryAction: (id: string) => void }>;
async function rowMenu(screen: Awaited<ReturnType<typeof mount>>['screen'], id: string): Promise<RowMenu> {
  const read = () => screen.findAll(node => node.props.testID === prefix && Array.isArray(node.props.secondaryActions))[0]?.props as RowMenu | undefined;
  await vi.waitFor(() => expect(read()?.secondaryActions.map(action => action.id)).toContain(id));
  return read()!;
}
function materialReads() {
  return home!.request.mock.calls.filter(([url]) => new URL(String(url)).pathname === '/v1/account/saved-secrets/resources/materials').length;
}

it.each([true, false])('opens disclosure without reading material, then reveals at the press through the real Action (phone=%s)', async phone => {
  const { screen } = await mount(phone);
  expect(materialReads()).toBe(0);
  // One ⋯ per row holds every operation; the list itself adds Select to it.
  const operations = await rowMenu(screen, 'reveal');
  expect(operations.secondaryActions.map(action => action.id)).toEqual(['build', 'both', 'reveal', 'rotate', 'remove']);
  await act(async () => operations.onSecondaryAction('reveal'));
  await vi.waitFor(() => expect(screen.findHostByTestId(`${prefix}.value-reveal`)).not.toBeNull());
  expect(materialReads()).toBe(0);
  await screen.pressByTestIdAsync(`${prefix}.value-reveal`);
  await vi.waitFor(() => expect(screen.findHostByTestId(`${prefix}.value-copy`)).not.toBeNull());
  expect(materialReads()).toBe(1);
  await screen.pressByTestIdAsync(`${prefix}.value.close`);
  expect(screen.findHostByTestId(`${prefix}.value-text`)).toBeNull();
});

it('links Rotate to the selected Saved Secret on the Environment Home without reading its value', async () => {
  const { screen, entry, scope } = await mount();
  const menu = await rowMenu(screen, 'rotate');
  const opened = new Promise<unknown>(resolve => { routing.spies.push.mockImplementationOnce(resolve); });
  menu.onSecondaryAction('rotate');
  expect(await opened).toEqual(buildCredentialsSecretRoute({
    ref: entry.ref, serverId: scope.serverId,
  }));
  expect(materialReads()).toBe(0);
  await screen.unmount();
});

const scopeNoticeId = 'project-deployments.environment.secret-scope';

it('keeps an admitted owner-bound secret available to a Team member with an empty picker catalog', async () => {
  const { screen, scope } = await mount(true, undefined, undefined, undefined, undefined, {
    teamMember: true, scope: { status: 'ready', reason: 'secret_scope_current', requiredGrantCount: 2, missingGrantCount: 0 },
  });
  expect(getSavedSecretCatalogSnapshot(scope)).toMatchObject({ status: 'ready', data: [] });
  expect(screen.findByTestId(prefix)).not.toBeNull();
  expect(screen.findByTestId(`${prefix}.unavailable`)).toBeNull();
  expect(screen.findByTestId(scopeNoticeId)).toBeNull();
  expect(materialReads()).toBe(0);
});

it('shows a withdrawn binding scope once with its typed reason and recovery even while the picker can use the secret', async () => {
  const reason = 'secret_scope_resource_unavailable';
  const { screen, scope } = await mount(true, undefined, undefined, undefined, undefined, {
    scope: { status: 'unavailable', reason, requiredGrantCount: 2, missingGrantCount: 1 },
  });
  expect(getSavedSecretCatalogSnapshot(scope)?.data).not.toHaveLength(0);
  expect(screen.findByTestId(prefix)).not.toBeNull();
  expect(screen.findAllByType(SurfaceStateCard).filter(node => node.props.diagnosticCode === reason)
    .map(node => node.props.testID)).toEqual([scopeNoticeId]);
  await screen.pressByTestIdAsync(`${scopeNoticeId}.repair`);
  expect(routing.spies.push).toHaveBeenCalledWith(SETTINGS_ROUTES.secrets);
  expect(materialReads()).toBe(0);
});

it('opens withdrawn binding recovery on the affected Environment Home', async () => {
  const { DeploymentSecretBindingsNotice } = await import('./DeploymentSecretBindingsNotice');
  const homes = await serveActionHomes({
    homes: [
      { key: 'environment', serverUrl: 'https://withdrawn-binding-home.example', accountId: 'environment-account', currentAccount: true },
      { key: 'active', serverUrl: 'https://withdrawn-binding-active.example', accountId: 'active-account', currentAccount: true },
    ],
    route: () => undefined,
  });
  try {
    const serverId = homes.homes.environment.id;
    expect(getActiveServerSnapshot().serverId).toBe(homes.homes.active.id);
    const screen = await renderScreen(<DeploymentSecretBindingsNotice serverId={serverId} canManageBindings
      secretScope={{ status: 'unavailable', reason: 'secret_scope_resource_unavailable', requiredGrantCount: 1, missingGrantCount: 1 }} />);
    const opened = new Promise(resolve => {
      routing.spies.push.mockImplementationOnce(href => resolve({ href, serverId: getActiveServerSnapshot().serverId }));
    });
    await screen.pressByTestIdAsync(`${scopeNoticeId}.repair`);
    expect(await opened).toEqual({ href: SETTINGS_ROUTES.secrets, serverId });
    await screen.unmount();
  } finally {
    await standardCleanup();
    await homes.dispose();
  }
});

const ada = { accountId: 'ada-account', displayName: 'Ada' };
/** Saves one added variable; the answer is what `deployments.bindings.set` returns or throws. */
async function saveVariable(answer: () => Record<string, unknown>) {
  const { DeploymentBindingsSetResultV1Schema } = await import('@happier-dev/protocol/deployments/deploymentActionsV1');
  const { screen, scope } = await mount(true, undefined, undefined, undefined, { readEnvironment: vi.fn(),
    setBindings: (async (input: { environmentId: string; expectedRevision: number }) => DeploymentBindingsSetResultV1Schema.parse({
      ok: true, environmentId: input.environmentId, revision: input.expectedRevision + 1, ...answer() })) as never });
  const { storage } = await import('@/sync/domains/state/storage');
  const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
  const machine = createMachineFixture({ id: 'team-server' });
  await act(async () => storage.setState({
    machineListByServerId: { [scope.serverId]: [{ ...machine, metadata: { ...machine.metadata!, displayName: 'build-01' } }] },
    machineListStatusByServerId: { [scope.serverId]: 'idle' } }));
  await screen.pressByTestIdAsync('project-deployments.environment.variables.add');
  await vi.waitFor(() => expect(screen.findHostByTestId('project-deployments.environment.variables.add.fact')).not.toBeNull());
  const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
  const menu = screen.findAllByType(DropdownMenu).find(node => node.props.items?.some((item: { id: string }) => item.id === 'fact'))!;
  await act(async () => menu.props.onSelect('fact'));
  await act(async () => screen.changeTextByTestId('project-deployments.environment.variables.add.name', 'PREVIEW_URL'));
  await screen.pressByTestIdAsync('project-deployments.environment.variables.add.save');
  await screen.pressByTestIdAsync('project-deployments.environment.variables.save');
  await act(async () => { await Promise.resolve(); });
  return screen;
}

it.each([
  ['a computer of another person', [{ machineId: 'mine', owner: 'you' }, { machineId: 'team-server', owner: ada }], 'Secrets were sent to build-01 (Ada).'],
  ['one whose name is not readable here', [{ machineId: 'elsewhere', owner: ada }], 'Secrets were sent to a computer of Ada.'],
  ['computers the person can’t see', [{ machineId: 'team-server', owner: ada }, { machineId: 'h1', owner: null }, { machineId: 'h2', owner: null }],
    'Secrets were sent to build-01 (Ada) and 2 computers you can’t see.'],
  ['only their own', [{ machineId: 'mine', owner: 'you' }], null],
  ['nothing new', undefined, null],
] as const)('says after a save which computers received the secrets: %s', async (_case, secretRecipients, line) => {
  const screen = await saveVariable(() => secretRecipients ? { secretRecipients } : {});
  await vi.waitFor(() => expect(screen.findByTestId('project-deployments.environment.variables.save')).toBeNull());
  const text = screen.getTextContent();
  if (line) expect(text).toContain(line); else expect(text).not.toContain('Secrets were sent');
});

it('keeps the Variables page to variables: no Machine services or API token rows under the table', async () => {
  const { screen } = await mount();
  expect(screen.findByTestId('project-deployments.environment.variables.services')).toBeNull();
  expect(screen.findByTestId('project-deployments.environment.variables.ci')).toBeNull();
});

it('points a new variable at another service export through the same draft and binding write', async () => {
  const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
  const { screen } = await mount(false, [{ environmentId: 'environment-data', export: 'database', service: 'db' }]);
  const menu = () => screen.findAllByType(DropdownMenu).find(node => node.props.popoverAccessibilityLabel !== undefined
    && node.props.items?.some((item: { id: string }) => item.id === 'reference'));
  expect(menu()).toBeDefined();
  await act(async () => menu()!.props.onSelect('reference'));
  await act(async () => screen.changeTextByTestId('project-deployments.environment.variables.add.name', 'database_url'));
  const target = screen.findAllByType(DropdownMenu).find(node => node.props.testID === 'project-deployments.environment.variables.add.reference')!;
  await act(async () => target.props.onSelect(JSON.stringify(['environment-data', 'database'])));
  await screen.pressByTestIdAsync('project-deployments.environment.variables.add.save');
  await vi.waitFor(() => expect(screen.findByTestId('project-deployments.environment.variable.DATABASE_URL')).not.toBeNull());
  expect(screen.findByTestId('project-deployments.environment.variables.save')).not.toBeNull();
});

it('asks for the Environment first, this one leading, when the Project has others to point into (R7-D1)', async () => {
  const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
  const base = createDeploymentEnvironmentDetailV1();
  const { screen } = await mount(false, [], undefined,
    new Map([['environment-data', { name: 'Data', machineIds: [] }],
      [base.environment.id, { name: 'Production', machineIds: [] }]]));
  const menu = () => screen.findAllByType(DropdownMenu).find(node => node.props.popoverAccessibilityLabel !== undefined
    && node.props.items?.some((item: { id: string }) => item.id === 'reference'));
  // Another Environment can share a service, so the pointer is offered although this one shares none.
  expect(menu()).toBeDefined();
  await act(async () => menu()!.props.onSelect('reference'));
  const environments = screen.findAllByType(DropdownMenu)
    .find(node => node.props.testID === 'project-deployments.environment.variables.add.referenceEnvironment')!;
  expect(environments.props.items.map((item: { id: string }) => item.id)).toEqual([base.environment.id, 'environment-data']);
  // This Environment shares nothing: the step says where to share one instead of an empty menu.
  expect(screen.findByTestId('project-deployments.environment.variables.add.referenceNone')).not.toBeNull();
});

it('opens Variables with no private reads and resolves only the other Environment the person chooses', async () => {
  const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
  const base = createDeploymentEnvironmentDetailV1();
  const database = { key: 'database', service: 'db', containerPort: 5432,
    scheme: 'postgres', exposure: 'loopback' as const, transport: { kind: 'iroh' as const } };
  const readEnvironment = vi.fn<DeploymentReadTransportV1['readEnvironment']>(async (scope, environmentId) => ({
    ok: true, value: {
      ...base, environment: { ...base.environment, serverId: scope.serverId, id: environmentId }, targetLinks: [],
      content: { ...base.content, ownServer: { rollout: 'recreate', autoRestorePreviousRelease: false,
        serviceExports: [
          { key: 'unshared', service: 'redis', containerPort: 6379, scheme: 'redis', exposure: 'loopback' },
          ...(environmentId === 'environment-data' ? [database] : []),
        ] } },
    },
  }));
  // The write transport acknowledges one revision. The real form and the draft owner construct its patch.
  const setBindings = vi.fn<EnvironmentBindingsCommit>(async input => ({
    ok: true, environmentId: input.environmentId, revision: input.expectedRevision + 1,
  }));
  const { screen, readBindings, controller, environmentId, scope } = await mount(false, [], undefined, new Map([
    ['environment-data', { name: 'Data', machineIds: ['data-machine'] }],
    ['environment-empty', { name: 'Empty', machineIds: [] }],
    [base.environment.id, { name: 'Current app', machineIds: [] }],
  ]), { readEnvironment, setBindings });
  await act(() => publishMachineInventoryForTest(scope, [createMachineFixture({ id: 'data-machine',
    metadata: createMachineMetadataFixture({ displayName: 'Database host' }),
  })]));
  const prefix = 'project-deployments.environment.variables.add';
  const choice = (suffix: string) => screen.findAllByType(DropdownMenu).find(node => node.props.testID === `${prefix}.${suffix}`);
  const open = async () => {
    const menu = screen.findAllByType(DropdownMenu).find(node => node.props.items?.some((item: { id: string }) => item.id === 'reference'));
    expect(menu).toBeDefined();
    await act(async () => menu?.props.onSelect('reference'));
  };
  try {
    expect(readEnvironment).not.toHaveBeenCalled();
    await open();
    expect(readEnvironment).not.toHaveBeenCalled();
    expect(choice('referenceEnvironment')?.props.selectedId).toBe(environmentId);
    expect(choice('referenceEnvironment')?.props.items.map((item: { id: string }) => item.id))
      .toEqual([environmentId, 'environment-data', 'environment-empty']);

    await act(async () => choice('referenceEnvironment')?.props.onSelect('environment-empty'));
    await vi.waitFor(() => {
      expect(screen.findByTestId(`${prefix}.referenceLoading`)).toBeNull();
      expect(choice('reference')?.props.items ?? []).toEqual([]);
      expect(screen.findByTestId(`${prefix}.referenceNone`)).not.toBeNull();
    });
    expect(readEnvironment.mock.calls.map(([, id]) => id)).toEqual(['environment-empty']);
    // The sentence leads to that environment's Settings › Private sharing (PAGE-ACCEPT-176 R8-D2).
    await screen.pressByTestIdAsync(`${prefix}.referenceNone.share`);
    expect(routing.spies.push).toHaveBeenCalledWith(deploymentEnvironmentRoute({ serverId: scope.serverId,
      projectSourceId: base.environment.projectSourceId, environmentId: 'environment-empty', tab: 'settings', section: 'sharing' }));

    expect(choice('referenceEnvironment')?.props.items).toContainEqual(expect.objectContaining({
      id: 'environment-data', title: 'Data', subtitle: 'Database host',
    }));
    await act(async () => choice('referenceEnvironment')?.props.onSelect('environment-data'));
    await vi.waitFor(() => expect(choice('reference')?.props.items.map((item: { id: string }) => item.id)).toEqual([JSON.stringify(['environment-data', 'database'])]));
    expect(readEnvironment.mock.calls.map(([, id]) => id)).toEqual(['environment-empty', 'environment-data']);
    expect(choice('reference')?.props.items[0].subtitle).toBe(t('projects.deployments.settingsSections.privateSharingHappierNetwork'));
    await act(async () => choice('reference')?.props.onSelect(JSON.stringify(['environment-data', 'database'])));
    await act(async () => screen.changeTextByTestId(`${prefix}.name`, 'database_url'));
    await screen.pressByTestIdAsync(`${prefix}.save`);
    const binding = {
      purpose: 'variable', name: 'DATABASE_URL', phase: 'runtime',
      source: { kind: 'reference', environmentId: 'environment-data', export: 'database', via: 'auto' },
    };
    expect(readBindings()).toContainEqual(expect.objectContaining(binding));
    expect(choice('reference')).toBeUndefined();
    await screen.pressByTestIdAsync('project-deployments.environment.variables.save');
    await vi.waitFor(() => expect(setBindings.mock.calls.map(([write]) => ({ environmentId: write.environmentId, set: write.set })))
      .toEqual([{ environmentId, set: [expect.objectContaining(binding)] }]));
    await open();
    expect(choice('referenceEnvironment')?.props.selectedId).toBe(environmentId);
    expect(readEnvironment.mock.calls.map(([, id]) => id)).toEqual(['environment-empty', 'environment-data']);
  } finally {
    await screen.unmount();
    controller?.retire();
  }
});

it('labels the Point-at fields and keeps what was typed when the page recomposes (R8-D3)', async () => {
  const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
  const { FieldItem } = await import('@/components/ui/forms/FieldItem');
  const base = createDeploymentEnvironmentDetailV1();
  const { screen, remount } = await mount(false, [], undefined,
    new Map([['environment-data', { name: 'Data', machineIds: [] }], [base.environment.id, { name: 'Production', machineIds: [] }]]));
  const prefix = 'project-deployments.environment.variables.add';
  const menu = (current: typeof screen) => current.findAllByType(DropdownMenu).find(node => node.props.items?.some((item: { id: string }) => item.id === 'reference'));
  await act(async () => menu(screen)!.props.onSelect('reference'));
  await act(async () => screen.changeTextByTestId(`${prefix}.name`, 'database_url'));
  await act(async () => screen.findAllByType(DropdownMenu).find(node => node.props.testID === `${prefix}.referenceEnvironment`)!
    .props.onSelect('environment-data'));
  expect(screen.findAllByType(FieldItem).map(node => node.props.label)).toEqual(expect.arrayContaining([
    t('projects.deployments.columnName'), t('projects.deployments.settingsSections.referenceEnvironment')]));
  const again = await remount();
  expect(again.findHostByTestId(`${prefix}.name`)?.props.value).toBe('DATABASE_URL');
  expect(again.findAllByType(DropdownMenu).find(node => node.props.testID === `${prefix}.referenceEnvironment`)?.props.selectedId)
    .toBe('environment-data');
  await again.pressByTestIdAsync(`${prefix}.cancel`);
  expect(again.findByTestId(`${prefix}.name`)).toBeNull();
  // Cancel forgets the draft: the next mount opens no form.
  const fresh = await remount();
  expect(fresh.findByTestId(`${prefix}.name`)).toBeNull();
  await fresh.unmount();
});

it('offers no service pointer when there is no declared export to point at', async () => {
  const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
  const { screen } = await mount(false);
  expect(screen.findAllByType(DropdownMenu).some(node => node.props.items?.some((item: { id: string }) => item.id === 'reference'))).toBe(false);
});

function rotatedFact(currentRevision: number) {
  return [{ machineId: 'machine-a', installationId: 'installation-a', facts: [{ name: 'API_KEY', phase: 'runtime',
    ref: formatSharedSavedSecretRefV1('resource-a'), runningRevision: 3, currentRevision, status: 'redeploy_required' }] }];
}

it('names a rotated secret from the controller facts and re-binds the newest revision in the draft before Save', async () => {
  const onDeploy = vi.fn();
  const { screen } = await mount(false, undefined, { secretRevisions: rotatedFact(4), onDeploy }, undefined, undefined, { sealedOn: 'server-a' });
  expect(screen.findByTestId(`${prefix}.rotated`)).not.toBeNull();
  expect(screen.findByTestId('project-deployments.environment.variables.sealed')).not.toBeNull();
  // Bound to revision 3 while 4 is saved: the primary control re-binds first; Deploy is not offered yet.
  await screen.pressByTestIdAsync('project-deployments.environment.variables.rotated.action');
  await vi.waitFor(() => expect(screen.findByTestId('project-deployments.environment.variables.save')).not.toBeNull());
  // Only a saved secret has reached the Machine.
  expect(screen.findByTestId('project-deployments.environment.variables.sealed')).toBeNull();
  expect(onDeploy).not.toHaveBeenCalled();
});

it('offers the same rebind once when the new revision is also blocking launch', async () => {
  const reason = 'secret_scope_resource_revision_changed';
  const { screen, readBindings } = await mount(false, undefined, { secretRevisions: rotatedFact(4) }, undefined, undefined, {
    scope: { status: 'actionNeeded', reason, requiredGrantCount: 1, missingGrantCount: 1 },
  });
  expect(screen.findAllByType(SurfaceStateCard).filter(node => node.props.diagnosticCode === reason)
    .map(node => node.props.testID)).toEqual([scopeNoticeId]);
  expect(screen.findByTestId('project-deployments.environment.variables.rotated')).toBeNull();
  await screen.pressByTestIdAsync(`${scopeNoticeId}.repair`);
  expect(readBindings()[0]?.source).toEqual({ kind: 'secret', ref: formatSharedSavedSecretRefV1('resource-a'), resourceRevision: 4 });
  expect(screen.findByTestId('project-deployments.environment.variables.save')).not.toBeNull();
  expect(screen.findByTestId(scopeNoticeId)).toBeNull();
  expect(materialReads()).toBe(0);
});

it('rebinds to the saved revision when deploy needs it before any runtime reports rotation', async () => {
  const { screen, entry, readBindings } = await mount(false, undefined, { secretRevisions: [], bindingRevision: 2 },
    undefined, undefined, {
      scope: { status: 'actionNeeded', reason: 'secret_scope_resource_revision_changed', requiredGrantCount: 1, missingGrantCount: 1 },
    });
  await screen.pressByTestIdAsync(`${scopeNoticeId}.repair`);
  expect(readBindings()[0]?.source).toEqual({ kind: 'secret', ref: entry.ref, resourceRevision: entry.revision });
  expect(screen.findByTestId('project-deployments.environment.variables.save')).not.toBeNull();
});

it('updates every stale variable sharing a saved secret in one revision edit', async () => {
  const second = createDeploymentSecretVariableBindingV1({ name: 'SECOND_KEY', phase: 'runtime',
    resourceId: 'resource-a', resourceRevision: 3 });
  const revisions = rotatedFact(4).map(row => ({ ...row,
    facts: [...row.facts, { ...row.facts[0]!, name: 'SECOND_KEY' }] }));
  const { screen, readBindings } = await mount(false, undefined, {
    secretRevisions: revisions, additionalBindings: [second],
  });
  await screen.pressByTestIdAsync('project-deployments.environment.variables.rotated.action');
  expect(readBindings().map(binding => binding.source)).toEqual([
    { kind: 'secret', ref: formatSharedSavedSecretRefV1('resource-a'), resourceRevision: 4 },
    { kind: 'secret', ref: formatSharedSavedSecretRefV1('resource-a'), resourceRevision: 4 },
  ]);
  expect(materialReads()).toBe(0);
});

it('offers Deploy once the binding already names the newest revision', async () => {
  const onDeploy = vi.fn();
  const { screen } = await mount(false, undefined, { secretRevisions: rotatedFact(4), onDeploy, bindingRevision: 4 });
  expect(screen.findByTestId(`${prefix}.rotated`)).not.toBeNull();
  await screen.pressByTestIdAsync('project-deployments.environment.variables.rotated.action');
  expect(onDeploy).toHaveBeenCalledTimes(1);
});

it('stays quiet when every running revision is current', async () => {
  const unchanged = [{ machineId: 'machine-a', installationId: 'installation-a', facts: [{ name: 'API_KEY', phase: 'runtime',
    ref: formatSharedSavedSecretRefV1('resource-a'), runningRevision: 3, currentRevision: 3, status: 'unchanged' }] }];
  const { screen } = await mount(false, undefined, { secretRevisions: unchanged });
  expect(screen.findByTestId(`${prefix}.rotated`)).toBeNull();
  expect(screen.findByTestId('project-deployments.environment.variables.rotated')).toBeNull();
});
