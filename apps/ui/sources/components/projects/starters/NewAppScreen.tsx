import * as React from 'react';
import { ScrollView, View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import type { RegistryCatalogItemSummary } from '@/registries/registryBrandMark';
import { rankByTitleMatch } from '@/components/store/catalog/storeSearchRank';
import { useAppList, useDeploymentStarterList, type useStarterList } from '@/components/store/catalog/storeRegistryLists';
import { RegistrySourcesUnavailable } from '@/components/capabilities/add/RegistrySourcesUnavailable';
import { registrySourceFailureLine } from '@/registries/describeRegistrySourceStatus';
import { PluginSurfaceProjectionDemand } from '@/components/plugins/surfaces/PluginSurfaceProjectionDemand';
import { REGISTRY_SOURCE_PROJECTION_SECTIONS } from '@/sync/domains/plugins/ui/projectionSections';

import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { TextLinkButton } from '@/components/ui/buttons/TextLinkButton';
import { SessionMachineField } from '@/components/sessions/new/placement/SessionPlacementChips';
import { FieldTextInput } from '@/components/ui/forms/FieldTextInput';
import { ValueFieldSelect } from '@/components/ui/forms/ValueFieldSelect';
import { createHappierNodeOutlet, HappierNodeOutletView, HappierRadioChoiceList, type HappierRadioChoiceOption } from '@happier-dev/plugin-ui/presentation';
import { projectPluginUiTheme } from '@/components/plugins/surfaces/pluginUiThemeProjection';
import { PAGE_LIST_METRICS } from '@/components/ui/lists/pageListMetrics';
import { ICON_SIZE, Icon } from '@/components/ui/icons/Icon';
import { KeyboardStickyFooter } from '@/components/ui/keyboardAvoidance/KeyboardStickyFooter';
import { NavigationBackChromeProvider } from '@/components/ui/layout/NavigationBackChrome';
import { PageHeader } from '@/components/ui/layout/PageHeader';
import { PagePinnedBar } from '@/components/ui/layout/PagePinnedBar';
import { useLayoutMaxWidth } from '@/components/ui/layout/layout';
import { usePageBackControl } from '@/components/ui/layout/usePageBackControl';
import { AttentionBanner } from '@/components/ui/lists/AttentionBanner';
import { ExpandableItem } from '@/components/ui/lists/ExpandableItem';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { BareSectionContent } from '@/components/ui/lists/BareSectionContent';
import { keepNewAppFactsTogether } from './keepNewAppFactsTogether';
import { NewAppDeployResultFooter } from './NewAppDeployResultFooter';
import {
  readNewAppSessionDraft,
  resetNewAppSessionDraft,
  writeNewAppSessionDraft,
  type NewAppSessionDraftDoor as Door,
} from './newAppDraftSession';
import { ItemList } from '@/components/ui/lists/ItemList';
import { ListPresentationProvider } from '@/components/ui/lists/listPresentation';
import { RoundButtonSizeScope } from '@/components/ui/buttons/RoundButton';
import { PageFrame } from '@/components/ui/layout/PageFrame';
import { usePopoverScrollSourceRef } from '@/components/ui/popover/PopoverScrollSource';
import { revealInScrollSource } from '@/components/ui/popover/revealInScrollSource';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { EmptyState } from '@/components/ui/empty/EmptyState';
import { Text } from '@/components/ui/text/Text';
import { WizardStepDots } from '@/components/onboarding/ui/WizardStepDots';
import { useThisComputerMachineId } from '@/components/machines/add/useMachineAddPaths';
import { ModalCardFooterActions } from '@/modal/components/card/ModalCardFooterActions';
import { useFlowSheetGutterPx } from '@/modal/components/card/ModalCardFrame';
import { useIsBottomSheet } from '@/modal/components/card/sheetDragDismiss';
import { useModalCardChrome } from '@/modal/components/card/useModalCardChrome';
import type { CustomModalInjectedProps } from '@/modal/types';
import { randomUUID } from '@/platform/randomUUID';
import { useActiveServerAccountScope } from '@/sync/domains/state/storage';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { useActiveMachineFacts, useMachineListForServer } from '@/sync/store/hooks';
import { isOwnMachine } from '@/sync/store/domains/machines/ownMachines';
import { useMachinePresenceNowMs } from '@/hooks/machine/useMachinePresenceNowMs';
import { useReducedMotionPreference } from '@/hooks/ui/useReducedMotionPreference';
import { useMachineReachabilityRevision } from '@/sync/domains/machines/reachability/useMachineReachabilityRevision';
import { resolveMachineActionCandidates } from '@/utils/sessions/resolveMachineActionCandidates';
import { createFrontDoorUiActionExecutor } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { t } from '@/text';
import { safeRouterBack } from '@/utils/navigation/safeRouterBack';
import { requestOpenExternalUrl as openExternalUrl } from '@/utils/url/requestOpenExternalUrl';
import { useDeviceType } from '@/utils/platform/responsive';
import { formatPathRelativeToHome } from '@/utils/sessions/formatPathRelativeToHome';
import { createAdvancedDebounce } from '@/utils/timing/debounce';

import {
  buildStarterCreateInput,
  starterCreateNeed,
  createStarterIntentKeys,
  deriveRepositoryName,
  readStarterCreateOutcome,
  type StarterCreateOutcome,
  type StarterCreateInput,
} from './newAppDraft';
import { useOpenProject } from '../useOpenProject';
import { projectCheckoutParentPath } from '../activation/projectOpenChoices';
import type { ProjectSourceRepositorySelectorV1, ProjectSourceV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { StoreItemMark } from '@/components/store/catalog/StoreItemMark';
import type { DeploymentDraftFrame } from '@/components/projects/deployments/DeploymentEnvironmentDraft';
import { NewAppCodeSources } from './NewAppCodeSources';
import type { NewAppDeploySource } from './NewAppDeploySteps';
import type { TransientQuestionAnswerState } from '@/components/appShell/plugins/TransientQuestionForm';
import { useNewAppAutoSuggestions, type NewAppAutoChosen } from './auto/useNewAppAutoSuggestions';
import { DEFAULT_PROJECT_REPOSITORY_PROVIDER_KIND_V1 } from '@happier-dev/protocol/projects/starters/createV1';
import { applyDeploySuggestion, openStarterBuildSession, readDeploySuggestionRoute } from './applyDeploySuggestion';
import type { NewAppProjectCheckoutContext, NewAppStarterReceipt, NewAppSuggestionContext } from './newAppPresentation';
import { forgePublishTargetKey, useNewAppForges, type ForgeOwnerFact } from './useNewAppForges';
import { isRepositoryAddressCandidate } from '@/components/projects/sources/projectSourceAddress';
import { buildPluginsHomeRoute } from '@/components/settings/plugins/model/pluginsSurfaceRoutes';
import { areServerAccountScopesEqual, type ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import {
  ServerCredentialAccountScopeBindingProvider,
  useServerCredentialAccountScopeBinding,
} from '@/sync/domains/scope/useServerCredentialAccountScopes';
import type { QualifiedMachineV1 } from '@happier-dev/protocol/sessions/listFilter/sessionListFilterV1';

import type { MachineCreationContinuationDraft } from '@/components/machines/add/MachineCreationContinuation';

const NewAppMachineSetup = React.lazy(() => import('./NewAppMachineSetup').then(module => ({ default: module.NewAppMachineSetup })));
const NewAppDeploySteps = React.lazy(() => import('./NewAppDeploySteps').then(module => ({ default: module.NewAppDeploySteps })));
const NewAppAutoStep = React.lazy(() => import('./auto/NewAppAutoStep').then(module => ({ default: module.NewAppAutoStep })));
const NewAppAutoAdjust = React.lazy(() => import('./auto/NewAppAutoAdjust').then(module => ({ default: module.NewAppAutoAdjust })));
const NewAppMakingSteps = React.lazy(() => import('./NewAppMakingSteps').then(module => ({ default: module.NewAppMakingSteps })));

/** A starter's own steps; the other ways continue through `deploy`: the Environment draft's Where → Configure → Review. */
type Step = 'start' | 'describe' | 'create' | 'deploy' | 'auto';
const STEPS: readonly Step[] = ['start', 'describe', 'create'];
/** Source, then the draft's three steps (journey-deploy D3). */
// What, Where, Setup: Setup's named press creates and deploys, so there is no Review step (lab deploy-target-step-1129 dt8).
const DEPLOY_STEPS: readonly DeploymentDraftFrame['step'][] = ['where', 'configure'];
/** The lab's From the catalog row: two apps, the rest one press away in the Store (dt10-what-repo). */
const CATALOG_TILES = 2;
const REGISTRY_SEARCH_PAUSE_MS = 180;
/** A catalog tile says what the app is in its listing's own lead clause (lab: a short line); the listing has the rest. */
const leadSentence = (text: string) => {
  const clause = /^.+?(?:[.!?](?=\s|$)|(?=[:;]\s)|(?=\s[—–-]\s))/.exec(text.trim())?.[0] ?? text.trim();
  return clause.replace(/[.!?]$/, '');
};
const catalogDoor = (item: RegistryCatalogItemSummary): Door => `catalog:${JSON.stringify([item.sourceId, item.itemId])}`;
const catalogDeploySource = ({ sourceId, itemId, version }: RegistryCatalogItemSummary): NewAppDeploySource =>
  ({ kind: 'catalogApp', app: { sourceId, itemId, ...(version ? { version } : {}) } });
/** A starter's tile among Something new or already built, whose other tiles are doors. */
export type StarterReference = Readonly<{ itemId: string; sourceId?: string; version?: string }>;
const starterOption = (item: RegistryCatalogItemSummary) => `starter:${JSON.stringify([item.sourceId, item.itemId])}`;

/** The Action each control uses (lab s1 NOTES "actions"). */
const CREATE_ACTION = 'projects.starters.create' as const;
const EMPTY_MACHINES: ReturnType<typeof useActiveMachineFacts> = Object.freeze([]) as unknown as ReturnType<typeof useActiveMachineFacts>;

type CreateState =
  | Readonly<{ kind: 'running' }>
  | StarterCreateOutcome
  /**
   * The Project exists (Plan 60 §3.3 "Project ready"). With `draftOpened`, its first Session's message is already open in
   * New session and starts when the person sends it; without, opening it did not happen and Start building retries.
   */
  | Readonly<{
      kind: 'projectReady';
      created: Extract<StarterCreateOutcome, { kind: 'created' }>;
      draftOpened?: true;
    }>;

export type NewAppScreenProps = Partial<
  Pick<CustomModalInjectedProps, 'onClose' | 'setChrome'>
> &
  Readonly<{
    starter?: StarterReference | null;
    starterReceipt?: NewAppStarterReceipt | null;
    /** The ways to bring code you already have; offered when the entry that opened New app has them. */
    onClone?: (() => void) | null;
    /** Deploy an app here (a Machine's Services): that Machine stays chosen through every source that places work. */
    machine?: QualifiedMachineV1 | null;
    /** Explicit Home id when opened on a non-active Home without a Machine or Project context. */
    serverId?: string | null;
    /** A Project's Deploy an app: that Project's code starts chosen as Your code. */
    projectSourceId?: string | null;
    projectSourceServerId?: string | null;
    /** A Source-less Project's checkout: carried in as the chosen folder code source. */
    projectCheckout?: NewAppProjectCheckoutContext | null;
    /** Review the build preview named by a Deploy to Production entry point. */
    /** A checked Session suggestion to open with its description and first card already selected. */
    suggestion?: NewAppSuggestionContext | null;
    /** An empty state's "Describe your app": the dialog opens on the describe step (journey-deploy S1). */
    startOn?: 'describe' | null;
    prepareRailpack?: Extract<NewAppDeploySource, { kind: 'repository' }>['prepareRailpack'] | null;
    /** An app chosen before the flow opened: it starts on Where. */
    catalogApp?: RegistryCatalogItemSummary | null;
  }>;

function readMachineHomeDir(
  machine: Readonly<{ metadata?: unknown }> | null | undefined,
): string | null {
  const homeDir = (
    machine?.metadata as { homeDir?: unknown } | null | undefined
  )?.homeDir;
  return typeof homeDir === 'string' && homeDir ? homeDir : null;
}

/**
 * New app from a starter (Plan 60 §3.2/§5, lab servers-deploy s1): pick a starter, describe the app,
 * review what will be created, then `projects.starters.create` makes the repository, Source and
 * Project, and the description opens as the first message of a new Session in it. A dialog on a
 * computer, a pushed page on a phone (the same steps, recomposed).
 */
export const NewAppScreen = React.memo(function NewAppScreen(
  props: NewAppScreenProps,
) {
  const { theme } = useUnistyles();
  const pluginTheme = React.useMemo(() => projectPluginUiTheme(theme), [theme]);
  const router = useRouter();
  const openProject = useOpenProject();
  const devicePhone = useDeviceType() === 'phone';
  // Narrow is the body's measured width, not the device: 200% text or a narrow pane recomposes like a phone (tiles in
  // one column, the summary's facts beneath their labels, the footer's note above its actions) (DESIGN-ACCEPT R1).
  const [bodyWidth, setBodyWidth] = React.useState<number | null>(null);
  const phone = devicePhone || (bodyWidth !== null && bodyWidth < PAGE_LIST_METRICS.rowStackBelowWidthPx);
  // The page's sections stand on PageFrame's reading column; the pinned bar's contents take the same one.
  const pageMaxWidth = useLayoutMaxWidth('reading');
  const dialog = props.setChrome !== undefined;
  const flowGutter = useFlowSheetGutterPx();
  const cardScrollSource = usePopoverScrollSourceRef();
  const reducedMotion = useReducedMotionPreference();
  const activeScope = useActiveServerAccountScope();
  const starterReceipt = props.starterReceipt;
  const requiredScope = starterReceipt?.scope ?? props.prepareRailpack?.scope;
  const explicitServerId = requiredScope?.serverId
    ?? props.projectSourceServerId
    ?? props.projectCheckout?.serverId
    ?? props.serverId
    ?? props.machine?.serverId
    ?? null;
  const targetServerId = explicitServerId ?? activeScope?.serverId ?? null;
  const scopeBindingState = useServerCredentialAccountScopeBinding(targetServerId);
  const lifetime: ServerAccountScopeLifetime | null =
    scopeBindingState.binding && (!requiredScope || areServerAccountScopesEqual(requiredScope, scopeBindingState.binding.scope))
      ? scopeBindingState.binding
      : null;
  const scope = lifetime?.scope ?? null;
  const scopedMachine = props.machine && scope && areServerProfileIdentifiersEquivalent(props.machine.serverId, scope.serverId)
    ? props.machine
    : null;
  const isActiveHome = Boolean(scope && activeScope && areServerProfileIdentifiersEquivalent(scope.serverId, activeScope.serverId));
  const serverMachines = useMachineListForServer(scope?.serverId ?? '', scope != null);
  const activeMachines = useActiveMachineFacts(isActiveHome && serverMachines === null);
  const knownMachines = serverMachines ?? (isActiveHome ? activeMachines : EMPTY_MACHINES);
  const presenceNowMs = useMachinePresenceNowMs(knownMachines);
  const reachabilityRevision = useMachineReachabilityRevision(scope != null, scope ?? undefined);
  // Only a Machine that is online now can build the app (a Home can hold hundreds of offline ones).
  const machines = React.useMemo(
    () => resolveMachineActionCandidates(scope, knownMachines, { nowMs: presenceNowMs }),
    [knownMachines, presenceNowMs, reachabilityRevision, scope],
  );
  const thisComputerMachineId = useThisComputerMachineId();
  const draftScopeKey = !starterReceipt && scope ? `${scope.serverId}:${scope.accountId}` : null;
  const scopedCheckout = props.projectCheckout
    && !props.projectSourceId
    && (!scope || areServerProfileIdentifiersEquivalent(props.projectCheckout.serverId, scope.serverId))
    ? props.projectCheckout
    : null;
  const hasExplicitEntry = Boolean(
    props.starter || props.projectSourceId || props.projectCheckout || props.startOn || props.suggestion || props.prepareRailpack || props.catalogApp,
  );
  const initialSessionDraft = React.useMemo(
    () => (draftScopeKey && !hasExplicitEntry ? readNewAppSessionDraft(draftScopeKey) : null),
    // Read once on mount for the bound scope when already available synchronously.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const restoredDraftScopeRef = React.useRef<string | null>(draftScopeKey);
  const userInteractedRef = React.useRef(false);
  const [restoredFromClosed, setRestoredFromClosed] = React.useState(initialSessionDraft !== null);
  // The step's one search (lab f1src): Your code narrows its repositories, starters and the catalog ask their
  // registry read with the same query (the Store's search owner).
  const [query, setQuery] = React.useState(initialSessionDraft?.query ?? '');
  const [search, setSearch] = React.useState(
    initialSessionDraft?.query && !isRepositoryAddressCandidate(initialSessionDraft.query)
      ? initialSessionDraft.query.trim()
      : '',
  );
  const registrySearch = React.useMemo(() => createAdvancedDebounce(setSearch,
    { delay: REGISTRY_SEARCH_PAUSE_MS, immediateCount: 0 }), []);
  React.useEffect(() => registrySearch.cancel, [registrySearch]);
  // Your code → a pasted link to a repository that is not a Project here yet (P30-R21: carried as a draft operand until final review).
  const [pastedRepository, setPastedRepository] = React.useState<ProjectSourceRepositorySelectorV1 | null>(null);
  const changeQuery = React.useCallback((next: string) => {
    userInteractedRef.current = true;
    setQuery(next);
    // The pasted repository is the field's own reading: other text withdraws it until that text is read in turn.
    setPastedRepository(null);
    const term = isRepositoryAddressCandidate(next) ? '' : next.trim();
    if (term) registrySearch.debounced(term);
    else {
      registrySearch.cancel();
      setSearch('');
    }
  }, [registrySearch]);
  const startsWithRailpack = Boolean(props.prepareRailpack && props.projectSourceId);
  const [incomingSuggestionRoute] = React.useState(() => props.suggestion
    ? readDeploySuggestionRoute(props.suggestion.recommendation, props.suggestion.catalog) : null);
  const [step, setStep] = React.useState<Step>(starterReceipt ? 'create'
    : startsWithRailpack || props.catalogApp || incomingSuggestionRoute?.kind === 'where' ? 'deploy'
    : incomingSuggestionRoute?.kind === 'needsCreateInput' ? 'describe'
    : props.suggestion || props.startOn === 'describe' ? 'auto' : 'start');
  // Keep the selected starter available when its gallery stops reading or a search hides its tile.
  const [pickedStarter, setPickedStarter] = React.useState<StarterReference | RegistryCatalogItemSummary | null>(
    props.starter ?? (props.suggestion ? suggestedStarterReference(props.suggestion) : null),
  );
  const [appliedSuggestion, setAppliedSuggestion] = React.useState<NewAppAutoChosen | null>(props.suggestion ?? null);
  const resolvingSuggestedStarter = step === 'describe' && pickedStarter !== null && !('title' in pickedStarter)
    && appliedSuggestion?.recommendation.source.kind === 'starter';
  const { read: starterCatalog, items: starters, state: starterState } =
    useDeploymentStarterList(
      { query: search, scope: scope ?? undefined },
      { presented: (step === 'start' || resolvingSuggestedStarter) && scope !== null },
      machines.length > 0,
    );
  // Describe your app (journey-deploy S1/S2/S!): the suggestion owner's last report, and the setup the person chose.
  const auto = useNewAppAutoSuggestions({ serverId: scope?.serverId ?? null, active: step === 'auto',
    projectSourceId: props.projectSourceId ?? null,
    initial: props.suggestion ? { description: props.suggestion.description, chosen: props.suggestion } : null });
  // The open questions round's answers (journey-deploy F2): the step owns them, the footer sends them.
  const [questionAnswers, setQuestionAnswers] = React.useState<TransientQuestionAnswerState | null>(null);
  // Adjust (journey-deploy autoAdjust) is a view of the cards: it holds only while a chosen setup is shown.
  const [adjusting, setAdjusting] = React.useState(false);
  const [adjustNote, setAdjustNote] = React.useState('');
  // Deploy an app → Your code: a repository Project, chosen instead of a starter (lab f1src). One choice at a time.
  const [codeSource, setCodeSource] = React.useState<Readonly<{ id: string; name: string | null }> | null>(
    props.projectSourceId && !props.catalogApp ? { id: props.projectSourceId, name: null } : (initialSessionDraft?.codeSource ?? null),
  );
  const codeSourceId = codeSource?.id ?? null;
  // A Source-less Project's checkout carried in from the Project header's Publish button starts chosen in Your code.
  const [projectCheckoutSelected, setProjectCheckoutSelected] = React.useState(
    Boolean(props.projectCheckout && !props.projectSourceId && !props.starter),
  );
  // Already built and From the catalog (lab f1src): a way that continues outside this dialog, chosen like the others.
  const [door, setDoor] = React.useState<Door | null>(props.catalogApp ? catalogDoor(props.catalogApp) : initialSessionDraft?.door ?? null);
  // What the deploy steps deploy, once the source step is answered; the draft frames each of its steps here.
  const [deploySource, setDeploySource] = React.useState<NewAppDeploySource | null>(() => props.prepareRailpack && props.projectSourceId
    ? { kind: 'repository', projectSourceId: props.projectSourceId, prepareRailpack: props.prepareRailpack }
    : props.catalogApp ? catalogDeploySource(props.catalogApp)
    : incomingSuggestionRoute?.kind === 'where'
      ? { kind: 'catalogApp', app: incomingSuggestionRoute.app, targetId: incomingSuggestionRoute.targetId }
      : null);
  const [deployFrame, setDeployFrame] = React.useState<DeploymentDraftFrame | null>(null);
  const leaveDeploy = React.useCallback(() => {
    setStep('start');
    setDeployFrame(null);
  }, []);
  const [footerLogOutlet] = React.useState(createHappierNodeOutlet);
  const deploySteps = React.useMemo(() => ({
    onFrame: setDeployFrame,
    onExit: leaveDeploy,
    ...(dialog ? { footerLogOutlet } : {}),
  }), [dialog, footerLogOutlet, leaveDeploy]);
  const startDeploy = React.useCallback((next: NewAppDeploySource) => {
    setDeploySource(next);
    setDeployFrame(null);
    setStep('deploy');
  }, []);
  const chooseCode = React.useCallback((next: Pick<ProjectSourceV1, 'id' | 'name'> | null) => {
    userInteractedRef.current = true;
    setCodeSource(next);
    if (next) {
      setProjectCheckoutSelected(false);
      setPickedStarter(null);
      setAppliedSuggestion(null);
      setDoor(null);
      setPastedRepository(null);
    }
  }, []);
  const chooseProjectCheckout = React.useCallback(() => {
    userInteractedRef.current = true;
    setProjectCheckoutSelected(true);
    setCodeSource(null);
    setPickedStarter(null);
    setAppliedSuggestion(null);
    setDoor(null);
    setPastedRepository(null);
  }, []);
  const chooseStarter = React.useCallback((next: RegistryCatalogItemSummary) => {
    userInteractedRef.current = true;
    setPickedStarter(next);
    setAppliedSuggestion(null);
    setProjectCheckoutSelected(false);
    setCodeSource(null);
    setDoor(null);
    setPastedRepository(null);
  }, []);
  const chooseDoor = React.useCallback((next: Door | null) => {
    userInteractedRef.current = true;
    setDoor(next);
    if (next) {
      setProjectCheckoutSelected(false);
      setPickedStarter(null);
      setAppliedSuggestion(null);
      setCodeSource(null);
      setPastedRepository(null);
    }
  }, []);
  const choosePastedRepository = React.useCallback((selector: ProjectSourceRepositorySelectorV1) => {
    userInteractedRef.current = true;
    setPastedRepository(selector);
    setProjectCheckoutSelected(false);
    setPickedStarter(null);
    setAppliedSuggestion(null);
    setCodeSource(null);
    setDoor(null);
  }, []);
  // The catalog's first apps, read only while the person is choosing a way in.
  const appCatalog = useAppList(
    { query: search, scope: scope ?? undefined },
    { presented: step === 'start' && scope !== null },
  );
  // Keep the selected version if the catalog refreshes or the draft is reopened.
  const [chosenCatalogApp, setChosenCatalogApp] = React.useState<RegistryCatalogItemSummary | null>(props.catalogApp ?? initialSessionDraft?.catalogApp ?? null);
  React.useEffect(() => {
    if (!draftScopeKey || hasExplicitEntry || restoredDraftScopeRef.current !== null || userInteractedRef.current) return;
    restoredDraftScopeRef.current = draftScopeKey;
    const saved = readNewAppSessionDraft(draftScopeKey);
    if (!saved) return;
    setRestoredFromClosed(true);
    setQuery(saved.query);
    setSearch(saved.query && !isRepositoryAddressCandidate(saved.query) ? saved.query.trim() : '');
    setCodeSource(saved.codeSource);
    setDoor(saved.door);
    setChosenCatalogApp(saved.catalogApp ?? null);
  }, [draftScopeKey, hasExplicitEntry]);
  // Back from the chooser the chosen tile is brought into view: on a phone the catalog sits below the fold.
  const [revealChosenApp, setRevealChosenApp] = React.useState(0);
  const bodyScrollRef = React.useRef<ScrollView>(null);
  const catalogTilesRef = React.useRef<View>(null);
  const scrollSource = dialog ? cardScrollSource : bodyScrollRef;
  React.useEffect(() => {
    if (revealChosenApp === 0) return;
    const frame = requestAnimationFrame(() => {
      revealInScrollSource(catalogTilesRef.current, scrollSource, { reducedMotion });
    });
    return () => cancelAnimationFrame(frame);
  }, [revealChosenApp, scrollSource, reducedMotion]);
  const catalogApps = React.useMemo(() => {
    // Only two show, so the app that is called what was searched for leads, as in the Store's own search.
    const first = rankByTitleMatch(appCatalog.items, search).slice(0, CATALOG_TILES);
    if (!chosenCatalogApp || catalogDoor(chosenCatalogApp) !== door) return first;
    const index = first.findIndex((item) => catalogDoor(item) === door);
    if (index < 0) return [chosenCatalogApp, ...first.slice(0, CATALOG_TILES - 1)];
    first[index] = chosenCatalogApp;
    return first;
  }, [appCatalog.items, search, chosenCatalogApp, door]);
  const builtOptions = React.useMemo((): Array<HappierRadioChoiceOption<Door>> => [
    {
      id: 'built:image',
      testID: 'newApp.built.image',
      leading: <Icon name="image" size={ICON_SIZE.sm} color={theme.colors.text.secondary} />,
      title: t('newApp.builtImage'),
      description: t('newApp.builtImageSubtitle'),
    },
    {
      id: 'built:compose',
      testID: 'newApp.built.compose',
      leading: <Icon name="file-text" size={ICON_SIZE.sm} color={theme.colors.text.secondary} />,
      title: t('newApp.builtCompose'),
      description: t('newApp.builtComposeSubtitle'),
    },
    // Code that lives only on a Machine (no repository): sent from that folder at each deploy (5b9abfcb2b6).
    {
      id: 'built:folder',
      testID: 'newApp.built.folder',
      leading: <Icon name="folder-open" size={ICON_SIZE.sm} color={theme.colors.text.secondary} />,
      title: t('newApp.builtFolder'),
      description: t('newApp.builtFolderSubtitle'),
    },
  ], [theme.colors.text.secondary]);
  const catalogOptions = React.useMemo((): Array<HappierRadioChoiceOption<Door>> => catalogApps.map((item) => ({
    id: catalogDoor(item),
    testID: `newApp.catalog.${item.itemId}`,
    title: item.title,
    ...(item.description ? { description: leadSentence(item.description) } : {}),
    leading: <StoreItemMark facts={{ kind: item.kind, title: item.title, brand: item.brandMark }} size={ICON_SIZE.sm} />,
  })), [catalogApps]);
  const [description, setDescription] = React.useState(props.suggestion?.description ?? '');
  const [name, setName] = React.useState('');
  const initialMachineId = props.machine
    && (!explicitServerId || areServerProfileIdentifiersEquivalent(props.machine.serverId, explicitServerId))
    ? props.machine.machineId
    : null;
  const [machineId, setMachineId] = React.useState<string | null>(initialMachineId);
  const [addingMachine, setAddingMachine] = React.useState(false);
  const [machineHomeMismatch, setMachineHomeMismatch] = React.useState(false);
  const [machineCreationDraft, setMachineCreationDraft] = React.useState<MachineCreationContinuationDraft | null>(null);
  const [detailsOpen, setDetailsOpen] = React.useState(false);
  const [creation, setCreate] = React.useState<CreateState | null>(() => {
    const outcome = starterReceipt?.outcome;
    return outcome?.kind === 'created' ? { kind: 'projectReady', created: outcome } : outcome ?? null;
  });
  const receiptUnavailable = starterReceipt != null && !lifetime?.isCurrent();
  const create = receiptUnavailable ? null : creation;
  // One create intent per reviewed draft: a retry of the same review reuses it, so nothing is created twice.
  const [intentKeyFor] = React.useState(() => createStarterIntentKeys(randomUUID));
  const submittedInput = React.useRef<StarterCreateInput | null>(null);

  const starter = pickedStarter && ('title' in pickedStarter ? pickedStarter : starters.find((candidate) =>
    candidate.itemId === pickedStarter.itemId && (pickedStarter.sourceId === undefined || candidate.sourceId === pickedStarter.sourceId)));
  const hasStarterSelection = Boolean(starter || (pickedStarter?.sourceId && pickedStarter.version));
  React.useEffect(() => {
    if (resolvingSuggestedStarter && starter) setPickedStarter(starter);
  }, [resolvingSuggestedStarter, starter]);
  // Starters join Something new or already built while the step's search names them; at rest only the chosen one shows.
  const searchingStarters = search !== '';
  const otherOptions = React.useMemo((): Array<HappierRadioChoiceOption<string>> => [
    {
      id: 'describe',
      testID: 'newApp.describeApp',
      leading: <Icon name="sparkle" size={ICON_SIZE.sm} color={theme.colors.text.secondary} />,
      title: t('newApp.auto.entryTitle'),
      description: t('newApp.auto.entrySubtitle'),
    },
    ...builtOptions,
    ...(searchingStarters ? starters : starter ? [starter] : []).map((candidate) => ({
      id: starterOption(candidate),
      testID: `newApp.starter:${candidate.itemId}`,
      title: candidate.title,
      ...(candidate.description ? { description: candidate.description } : {}),
      leading: <Icon name="sparkle" size={ICON_SIZE.sm} color={theme.colors.text.secondary} />,
    })),
  ], [builtOptions, searchingStarters, starter, starters, theme.colors.text.secondary]);
  const effectiveMachineId =
    machineId ??
    (machines.some((candidate) => candidate.id === thisComputerMachineId)
      ? thisComputerMachineId
      : (machines[0]?.id ?? null));
  const machine =
    machines.find((candidate) => candidate.id === effectiveMachineId) ?? null;
  const homeDir = readMachineHomeDir(machine);

  // The setup chosen from the suggestions applies only while this draft is still that setup: a starter picked by hand
  // afterwards is not it. The create step's words, its Back and Create's plan brief all read this one answer.
  const suggestion = suggestionForDraft(appliedSuggestion, pickedStarter);
  // Code lives on (journey-deploy F5): the forge owner offers forges and says where the repository would go on each.
  const forge = useNewAppForges({ scope, machineId: effectiveMachineId, homeDir,
    active: step === 'describe', suggestion });
  const owner = forge.owner;
  // A suggested scratch setup creates an empty repository; a starter picked by hand clears it.
  const scratch = suggestion?.recommendation.source.kind === 'scratch';

  const repositoryName = deriveRepositoryName(name);
  const starterDraft = { starterId: pickedStarter?.itemId ?? null,
    starterSourceId: starter?.sourceId ?? pickedStarter?.sourceId, starterVersion: pickedStarter?.version,
    scratch, description, name, machineId: effectiveMachineId };
  // What a disabled Create app waits for, said in the footer (DESIGN-ACCEPT-2 batch 5).
  const createNeed = starterCreateNeed(starterDraft, { homeDir, owner: owner.kind === 'ready' ? owner.owner : null });
  const input = scope
    ? buildStarterCreateInput(
        starterDraft,
        {
          serverId: scope.serverId,
          homeDir,
          owner: owner.kind === 'ready' ? owner.owner : null,
          providerKind: forge.chosen,
          // The exact deployment the row described (two Azure orgs, cloud and self-managed GitLab): U5 9f807c9bfa6.
          provider: owner.kind === 'ready' ? { id: owner.target.provider.id, baseUrl: owner.target.provider.baseUrl } : null,
          requestKey: intentKeyFor({
            ...starterDraft,
            owner: owner.kind === 'ready' ? owner.owner : null,
            providerKind: forge.chosen,
            providerId: owner.kind === 'ready' ? owner.target.provider.id : null,
          }),
        },
      )
    : null;

  // Leaving without going anywhere: the modal host closes; as its own page, New app goes back.
  const close = React.useCallback(() => {
    if (props.onClose) props.onClose();
    else safeRouterBack({ router, fallbackHref: '/projects' });
  }, [props.onClose, router]);
  // Before a way out navigates forward, only a modal host steps aside. Going back as a page would race that navigation.
  const stepAside = React.useCallback(() => {
    props.onClose?.();
  }, [props.onClose]);
  // The build Session's first message opens in New session and waits for the person's Send (session.authoring.open).
  // A modal host steps aside; a page has nothing to step aside from, so it settles on Project ready and says so.
  const settleCreated = React.useCallback((created: Extract<StarterCreateOutcome, { kind: 'created' }>, draftOpened: boolean) => {
    if (draftOpened && props.onClose) props.onClose();
    else setCreate({ kind: 'projectReady', created, ...(draftOpened ? { draftOpened: true as const } : {}) });
  }, [props.onClose]);

  // Already built and a catalog app continue in this flow's deploy steps, whose draft asks for the Project (journey-deploy
  // imgCfg, catWhere); a catalog app picked here takes the same source as a suggested one. Browse steps aside first.
  const continueThroughDoor = (chosen: Door) => {
    if (!scope) return;
    if (chosen === 'describe') {
      setStep('auto');
      return;
    }
    if (chosen === 'built:image' || chosen === 'built:compose' || chosen === 'built:folder') {
      const folderContext = chosen === 'built:folder' && scopedCheckout
        ? {
            initialFolder: { machineId: scopedCheckout.machineId, path: scopedCheckout.path },
            ...(scopedCheckout.projectName ? { initialProjectName: scopedCheckout.projectName } : {}),
          }
        : {};
      startDeploy({
        kind: 'definition',
        definitionKind: chosen === 'built:image' ? 'image' : chosen === 'built:folder' ? 'folder' : 'compose',
        ...folderContext,
      });
      return;
    }
    const item = catalogApps.find((candidate) => catalogDoor(candidate) === chosen);
    if (!item) return;
    startDeploy(catalogDeploySource(item));
  };
  // The Store reads the person's sources through this one: the form's own proposal counts only when they hold it.
  const storeMachineId = machineId ?? (scope && machine && isOwnMachine(scope, machine) ? machine.id : null);
  const storeMachine = scopedMachine
    ?? (scope && storeMachineId ? { serverId: scope.serverId, machineId: storeMachineId } : null);
  // Every app, in the Store's own Add dialog in choose mode: the chosen app returns here selected (owner 11-28).
  const browseCatalog = async () => {
    if (!scope || !lifetime) return;
    const { openStoreAppChooseModal } = await import('@/components/store/StoreAppChooseModal');
    openStoreAppChooseModal({
      machine: storeMachine,
      scope,
      lifetime,
      onChoose: (item) => {
        setChosenCatalogApp(item);
        chooseDoor(catalogDoor(item));
        setRevealChosenApp((count) => count + 1);
      },
    });
  };
  // Every starter, where the catalog lists them: the Store's starter kind (journey-deploy jdF-src "All starters").
  const browseStarters = () => {
    stepAside();
    router.push(buildPluginsHomeRoute('app', { view: 'kind', kind: 'starter', machine: storeMachine }) as never);
  };

  const connectGithub = React.useCallback(() => {
    void (async () => {
      const [{ presentConnectSheet }, { BUNDLED_LEGACY_CONNECTED_ACCOUNT_COMPATIBILITY_BY_SERVICE_ID }] = await Promise.all([
        import('@/components/settings/connectedServices/setup/ConnectedServiceSetupModal'),
        import('@happier-dev/protocol/connect/generatedBuiltInLegacyConnectedAccountCompatibility'),
      ]);
      await presentConnectSheet({
        scope,
        service: BUNDLED_LEGACY_CONNECTED_ACCOUNT_COMPATIBILITY_BY_SERVICE_ID.github.service,
        intent: 'link',
      });
      // The SCM owner reads the repaired credential; the starter and writing stay in this screen.
      forge.recheck();
    })();
  }, [forge.recheck, scope]);
  // Code lives on · <forge> · owner/name · Private (journey-deploy F5). The forge is a choice only when more than one fits.
  const forgeTitle = forge.forges.find((candidate) => candidate.providerKind === forge.chosen)?.title
    ?? (owner.kind === 'ready' ? owner.target.provider.displayName : owner.kind === 'loading' ? null : owner.providerName)
    ?? forge.chosen ?? '';
  const codeLivesOnLine = owner.kind === 'ready'
    ? [forge.forges.length > 1 ? null : forgeTitle, `${owner.owner}/${repositoryName || '…'}`, t('newApp.privateRepository')]
      .filter(Boolean).join(' · ')
    : owner.kind === 'loading' ? '—'
      : owner.kind === 'needsAccount' ? t('newApp.forgeNeeded', { forge: forgeTitle })
        : t('newApp.forgeUnavailable', { forge: forgeTitle });
  const forgeChoice = forge.forges.length > 1 ? (
    <ValueFieldSelect
      testID="newApp.forge"
      label={t('newApp.codeLivesOn')}
      items={forge.forges.map((candidate) => ({ id: candidate.providerKind, title: candidate.title,
        ...forgeOptionLine(forge.ownerOf(candidate.providerKind), repositoryName) }))}
      selectedId={forge.chosen}
      onSelect={forge.choose}
      onOpenChange={(open) => { if (open) forge.probeAll(); }}
    />
  ) : null;
  const multipleOwnerProviders = owner.kind === 'ready'
    && new Set(owner.targets.map((candidate) => `${candidate.provider.id}\u0000${candidate.provider.baseUrl}`)).size > 1;
  const forgeOwnerChoice = owner.kind === 'ready' && owner.targets.length > 1 ? (
    <ValueFieldSelect
      testID="newApp.forgeOwner"
      label={t('files.sourceControlOperations.update.publishRepository.ownerLabel')}
      items={owner.targets.map((candidate) => ({
        id: forgePublishTargetKey(candidate),
        title: candidate.label,
        ...(multipleOwnerProviders ? { subtitle: candidate.provider.displayName } : {}),
      }))}
      selectedId={owner.selectedTargetKey}
      onSelect={forge.chooseTarget}
      fieldSpan="column"
    />
  ) : null;
  const forgeFailure = forge.catalogFailure
    ?? (owner.kind === 'unavailable' || owner.kind === 'needsAccount' ? owner.code : undefined);
  // The one way on when the chosen forge can't take the repository yet: connect GitHub here, or check again.
  const forgeRepair = forge.catalogFailure ? null : owner.kind === 'needsAccount' && forge.chosen === DEFAULT_PROJECT_REPOSITORY_PROVIDER_KIND_V1 ? (
    <RoundButton testID="newApp.connectGithub" size="small" display="inverted"
      title={t('newApp.connectGithub')} onPress={connectGithub} />
  ) : (owner.kind === 'needsAccount' || owner.kind === 'unavailable') && machine ? (
    <RoundButton testID="newApp.recheckGithub" size="small" display="inverted"
      title={t('newApp.retry')} onPress={forge.recheck} />
  ) : null;
  const addComputer = React.useCallback(() => {
    setMachineHomeMismatch(false);
    setAddingMachine(true);
  }, []);
  const returnFromMachineSetup = React.useCallback(() => setAddingMachine(false), []);
  const selectAddedMachine = React.useCallback((added: Readonly<{ machineId: string; serverId: string }>) => {
    if (!scope || !areServerProfileIdentifiersEquivalent(added.serverId, scope.serverId)) {
      setMachineHomeMismatch(true);
      return false;
    }
    setMachineHomeMismatch(false);
    setMachineId(added.machineId);
    setAddingMachine(false);
    return true;
  }, [scope]);

  const startSession = React.useCallback(
    async (
      outcome: Extract<StarterCreateOutcome, { kind: 'created' }>,
      boundLifetime: ServerAccountScopeLifetime | null = lifetime,
    ): Promise<boolean> => (boundLifetime && boundLifetime.isCurrent()
      ? openStarterBuildSession(outcome, name, boundLifetime, openProject)
      : false),
    [lifetime, name, openProject],
  );

  const submit = React.useCallback(async (retry = false) => {
    const reviewedInput = retry ? submittedInput.current ?? input : input;
    if (!reviewedInput || !scope || !lifetime || !lifetime.isCurrent()) return;
    const actionInput = retry && (create?.kind === 'failed' || create?.kind === 'outcomeUnknown') && create.resume
      ? { ...reviewedInput, resume: create.resume }
      : reviewedInput;
    // A visible retry keeps the submitted operands, including an earlier continuation after transport failure.
    submittedInput.current = actionInput;
    setStep('create');
    setCreate({ kind: 'running' });
    if (suggestion) {
      const { serverId: _serverId, starterId: _starterId, source: _source, description: submittedDescription, ...createInput } = actionInput;
      // The reviewed setup names the forge the person kept.
      const applied = await applyDeploySuggestion({ serverId: scope.serverId,
        suggestion: { ...suggestion.recommendation, repositoryProviderKind: actionInput.repository.providerKind },
        catalog: suggestion.catalog, description: submittedDescription,
        create: { input: createInput, lifetime } });
      if (applied.kind === 'created') {
        // Made: Making shows the first message opening, as the manual path's created outcome does.
        setCreate(applied.creation);
        settleCreated(applied.creation, await startSession(applied.creation, lifetime));
        return;
      }
      const settled = applied.kind === 'failed' && 'creation' in applied && applied.creation
        ? applied.creation
        : readStarterCreateOutcome({ kind: 'failed', code: applied.kind === 'failed' ? applied.code : applied.kind }, actionInput.resume);
      setCreate(settled);
      if (settled.kind === 'needsScmAccount') {
        forge.markNeedsAccount();
        setStep('describe');
      }
      return;
    }
    let outcome: StarterCreateOutcome;
    try {
      const execute = createFrontDoorUiActionExecutor(undefined, {
        serverId: scope.serverId,
        expectedAccountId: scope.accountId,
      });
      // This review is the Action's designed confirmation (uiConfirmation: 'direct').
      outcome = readStarterCreateOutcome(
        await execute(CREATE_ACTION, actionInput, { confirmed: true }),
        actionInput.resume,
      );
    } catch (error) {
      const code =
        error &&
        typeof error === 'object' &&
        'code' in error &&
        typeof error.code === 'string'
          ? error.code
          : 'starter_create_failed';
      outcome = readStarterCreateOutcome({ kind: 'failed', code }, actionInput.resume);
    }
    setCreate(outcome);
    if (outcome.kind === 'needsScmAccount') {
      forge.markNeedsAccount();
      setStep('describe');
      return;
    }
    if (outcome.kind === 'created') settleCreated(outcome, await startSession(outcome, lifetime));
  }, [create, forge.markNeedsAccount, input, lifetime, scope, settleCreated, startSession, suggestion]);

  // Use this setup (journey-deploy F4): the suggestion owner routes it. A starter continues in this flow's review, which
  // creates through the owner with the plan brief; a catalog app continues in this dialog's Where it runs.
  const applyChosenSuggestion = () => {
    const chosen = auto.chosen;
    if (!chosen || !scope) return;
    const applied = readDeploySuggestionRoute(chosen.recommendation, chosen.catalog);
    if (applied.kind === 'where') {
      // A catalog app is a pure deploy: Where it runs in this dialog, its suggested target already chosen.
      startDeploy({ kind: 'catalogApp', app: applied.app, targetId: applied.targetId });
      return;
    }
    if (applied.kind === 'needsCreateInput') {
      // A starter or scratch setup builds code: it continues in this flow's review (Code lives on, Built by), then a Session.
      setAppliedSuggestion(chosen);
      setDescription(auto.description);
      setPickedStarter(suggestedStarterReference(chosen));
      setProjectCheckoutSelected(false);
      setCodeSource(null);
      setDoor(null);
      setPastedRepository(null);
      setStep('describe');
    }
  };
  const applySuggestionRef = React.useRef(applyChosenSuggestion);
  applySuggestionRef.current = applyChosenSuggestion;

  const back = React.useCallback(() => {
    if (starterReceipt) close();
    else if (addingMachine) returnFromMachineSetup();
    else if (step === 'deploy') {
      // With nowhere to go back to, a page's arrow leaves: what was saved or started stays.
      if (deployFrame?.canGoBack === false) close();
      else if (deployFrame) deployFrame.back();
      else leaveDeploy();
    }
    // A setup chosen from the suggestions goes back to those cards, kept; a starter picked by hand, to the source step.
    else if (step === 'describe') setStep(suggestion ? 'auto' : 'start');
    else if (step === 'auto') {
      auto.stop();
      setStep('start');
    }
    else if (
      step === 'create' &&
      (create?.kind === 'failed' || create?.kind === 'outcomeUnknown')
    )
      setStep('describe');
    else close();
  }, [addingMachine, auto.stop, close, create?.kind, deployFrame, leaveDeploy, returnFromMachineSetup, starterReceipt, step, suggestion]);
  const pageBack = usePageBackControl('newApp.back', back);

  const deployStep = step === 'deploy' ? deployFrame?.step ?? 'where' : null;
  // The hand-off (deploying, or a stop after the press made something) has only the route line under the band
  // (lab dt10): no step heading or dots repeat where it went (R4 N1).
  const deployHandedOff = deployStep !== null && deployFrame?.handedOff === true;
  // The deploy steps count the source step first, then the draft's own (journey-deploy: four dots).
  // Describe your app is the source step's other way in: the same first dot of the same stepper.
  const stepIndex = deployStep ? 1 + DEPLOY_STEPS.indexOf(deployStep) : step === 'auto' ? 0 : STEPS.indexOf(step);
  // The source step already counts the deploy path's four dots, so choosing a source fills a dot instead of adding one
  // (PAGE-ACCEPT-176 R2-D5); only Describe your app, the other way in, has its own three.
  // One count per path (PAGE-ACCEPT-176 R8-D8, R9): a starter chosen on the source step already counts its own three, so
  // Continue fills the next dot of the same stepper instead of dropping one. Describe your app suggests a starter and
  // continues to its Configure, so it counts the same three.
  const starterPath = step === 'describe' || step === 'create' || step === 'auto'
    || (step === 'start' && hasStarterSelection && codeSourceId === null && !projectCheckoutSelected && door === null && pastedRepository === null);
  const stepCount = starterPath ? STEPS.length : 1 + DEPLOY_STEPS.length;
  // With nothing to pick, the state's own next step (Add a computer, Retry) is the only action. Your code continues
  // in that Project's own new-Environment draft (lab f1cfg); a starter continues here.
  const autoKind = auto.view.kind;
  const adjustingNow = adjusting && autoKind === 'recommendations' && auto.chosen !== null;
  // Making (DESIGN-ACCEPT-4 M1): the create Action, then the first message opening (a created outcome while startSession runs).
  const making = step === 'create' && !receiptUnavailable && (create === null || create.kind === 'running' || create.kind === 'created');
  const madeAndOpening = create?.kind === 'created';
  const primary = addingMachine ? null :
    step === 'deploy'
      ? deployFrame ? { ...deployFrame.primary, onPress: deployFrame.press } : null
      : step === 'auto'
      ? autoKind === 'describe'
        ? { title: t('newApp.auto.suggest'), disabled: !auto.description.trim() || !auto.runnerReady, onPress: auto.suggest, testID: 'newApp.auto.suggest' }
        : autoKind === 'recommendations'
          ? { title: t('newApp.auto.useSetup'), disabled: auto.chosen === null, onPress: () => { void applySuggestionRef.current(); }, testID: 'newApp.auto.useSetup' }
          : autoKind === 'noAgent'
            ? { title: t('newApp.auto.addMachine'), disabled: false, onPress: addComputer, testID: 'newApp.auto.addMachine' }
          : autoKind === 'questions'
            ? { title: t('newApp.auto.suggestAgain'), disabled: !questionAnswers?.ready || !auto.runnerReady,
                onPress: () => { if (questionAnswers?.ready) auto.answerQuestions(questionAnswers.answers); }, testID: 'newApp.auto.suggestAgain' }
            : null
      : step === 'start'
      ? {
          title: t('common.continue'),
          disabled: !hasStarterSelection && codeSourceId === null && !(projectCheckoutSelected && scopedCheckout) && door === null && pastedRepository === null,
          onPress: () => {
            if (pastedRepository !== null && scope) {
              // Carry the pasted repository as a draft operand; final reviewed creation persists the Source once (P30-R21).
              startDeploy({
                kind: 'pastedRepository',
                repository: pastedRepository,
                ...(props.projectSourceId ? { attachProjectSourceId: props.projectSourceId } : {}),
              });
              return;
            }
            if (door !== null) {
              continueThroughDoor(door);
              return;
            }
            if (projectCheckoutSelected && scopedCheckout) {
              startDeploy({
                kind: 'definition',
                definitionKind: 'folder',
                initialFolder: { machineId: scopedCheckout.machineId, path: scopedCheckout.path },
                ...(scopedCheckout.projectName ? { initialProjectName: scopedCheckout.projectName } : {}),
              });
              return;
            }
            if (codeSource !== null) {
              startDeploy({ kind: 'repository', projectSourceId: codeSource.id, ...(codeSource.name ? { projectName: codeSource.name } : {}) });
              return;
            }
            // Create owns the exact read even if the gallery has dropped the reviewed item.
            if (starter) setPickedStarter({ ...starter, version: pickedStarter?.version });
            setStep('describe');
          },
          testID: 'newApp.continue',
        }
      : step === 'describe'
        ? {
            title: t('newApp.create'),
            disabled: !input,
            onPress: () => {
              void submit();
            },
            testID: 'newApp.create',
          }
        : create?.kind === 'projectReady' && !create.draftOpened
          ? {
              title: t('newApp.startBuilding'),
              disabled: false,
              onPress: () => {
                void startSession(create.created).then((ok) => {
                  if (ok) settleCreated(create.created, true);
                });
              },
              testID: 'newApp.startBuilding',
            }
        : create?.kind === 'failed' || (create?.kind === 'outcomeUnknown' && create.resume
          // Reopened from Activity it has nothing to send again; the repository link is the way on.
          && (submittedInput.current || input))
          ? {
              title: t('newApp.retry'),
              disabled: !submittedInput.current && !input,
              onPress: () => {
                void submit(true);
              },
              testID: 'newApp.retry',
            }
          : null;
  const footerNote = addingMachine ? null :
    // A phone footer has room for the actions only (lab autoNoAgentp, autoThinkp).
    step === 'auto'
      ? phone ? null
        : autoKind === 'working' ? t('newApp.auto.workingNote')
        // Adjusting reads as a draft (jdF-autoAdjust): its footer says nothing is made yet, beside three actions.
        : autoKind === 'recommendations' ? adjustingNow ? t('newApp.deploy.nothingCreated') : auto.suggestedBy
        : autoKind === 'noAgent' ? t('newApp.auto.descriptionKept')
        : null :
    (deployStep === 'where' || deployStep === 'configure') && deployFrame?.waitingFor ? deployFrame.waitingFor :
    // Back from a failed first deploy: Setup changes what that press saved.
    deployStep === 'configure' && deployFrame?.savedNote ? deployFrame.savedNote :
    deployStep === 'where' ? t('newApp.deploy.nothingCreated') :
    // A Cancel on its way stops what would keep going.
    deployStep === 'deploying' ? deployFrame?.handoff?.phase === 'deploying'
      ? deployFrame.runHead?.cancel?.busy ? t('newApp.cancelingNote') : t('newApp.keepsGoing') : null :
    // Setup: the named press is the answer, so the footer says nothing changes before it; after a refusal, that nothing
    // was created; once something exists, its own notice says what (lab dt8).
    deployStep === 'configure' && deployFrame?.refused ? t('newApp.deploy.plan.nothingWasCreated') :
    // A press that cannot happen yet is never named as the next step (R6 D7): the field that holds it says why.
    deployStep === 'configure' && deployFrame && !deployFrame.created
      ? deployFrame.primary.disabled ? null
        // A Machine's own review (services, risks, ports) can only be read once the Environment exists, so the press
        // saves it first and asks before anything runs; it never claims nothing changes (UI-FIDELITY-R3 R3-6).
        : deployFrame.runsOn?.kind === 'machine' ? t('newApp.deploy.savesThenAsks', { action: deployFrame.primary.title })
        : t('newApp.deploy.nothingChangesUntil', { action: deployFrame.primary.title }) :
    making ? t('newApp.keepsGoing') :
    // Step B footer note matches lab f-b1 at both wide and phone widths ("Nothing is created yet").
    step === 'start'
      ? t('newApp.deploy.nothingCreated')
      : step === 'describe'
        ? createNeed ? t(`newApp.createNeeds.${createNeed}`) : t('newApp.reviewNote')
        : null;
  // A phone keeps what Setup's press waits on or asks in view beside the press (R7 #2, #3); wide, Setup's own line says it
  // where the person is looking, so the footer stays quiet (R6 D7).
  const footerStatus = phone && !addingMachine && deployStep === 'configure' ? deployFrame?.status ?? null : null;
  // A selected managed creation owns Cancel, including its disabled state while acquisition is pending.
  const machineOwnsExit = addingMachine && machineCreationDraft !== null;
  const showBack = !starterReceipt && !machineOwnsExit && (
    addingMachine ||
    (step === 'auto' && (autoKind === 'describe' || autoKind === 'nothing' || autoKind === 'failed')) ||
    (step === 'deploy' && (deployFrame?.canGoBack ?? deployStep !== 'deploying')) ||
    step === 'describe' ||
    (step === 'create' && (create?.kind === 'failed' || create?.kind === 'outcomeUnknown'))
  );
  // The step's quieter ways out, before Back and the primary (lab autoThink: Stop · Close; autoNoAgent: Choose a starter myself).
  const autoStop = auto.view.kind === 'working' ? (typeof auto.view.stop === 'object' ? 'refused' : auto.view.stop) : null;
  const autoSecondary: ReadonlyArray<Readonly<{ title: string; testID: string; onPress: () => void; loading?: boolean; disabled?: boolean }>> | null =
    step !== 'auto' || addingMachine ? null
    : adjustingNow ? [
        { title: t('common.back'), testID: 'newApp.auto.adjustBack', onPress: () => setAdjusting(false) },
        { title: t('newApp.auto.suggestAgain'), testID: 'newApp.auto.suggestAgain', disabled: !adjustNote.trim() || !auto.runnerReady,
          onPress: () => { const note = adjustNote.trim(); if (!note) return; setAdjusting(false); setAdjustNote(''); auto.suggestAgain(note); } },
      ]
    : autoKind === 'recommendations' ? [{ title: t('newApp.auto.adjust'), testID: 'newApp.auto.adjust', disabled: auto.chosen === null,
        onPress: () => setAdjusting(true) }]
    : autoKind === 'working' ? [
        // A refused Stop's Retry lives in its notice; while Stop is asked, the button waits for its answer.
        ...(autoStop === 'refused' ? [] : [{ title: t('newApp.auto.stop'), testID: 'newApp.auto.stop', onPress: () => auto.stop(),
          loading: autoStop === 'stopping' }]),
        { title: t('common.close'), testID: 'newApp.auto.close', onPress: () => closeRef.current() },
      ]
    : autoKind === 'noAgent' || autoKind === 'questions' ? [
        // Questions that came with cards can be skipped to those cards (PLAN §4 steps 2 → 3).
        ...(auto.view.kind === 'questions' && auto.view.skippable
          ? [{ title: t('common.skip'), testID: 'newApp.auto.skipQuestions', onPress: auto.skipQuestions }] : []),
        { title: t('newApp.auto.chooseStarter'), testID: 'newApp.auto.chooseStarter', onPress: () => backRef.current() },
      ]
    : null;
  const deploySecondary = step === 'deploy' ? deployFrame?.secondary ?? null : null;
  const ownServerLive = step === 'deploy' && deployFrame?.runsOn?.kind === 'machine' && deployFrame.handoff?.phase === 'live';
  // The deploy ask is revealed by the footer that answers it, once that footer is drawn: Discard makes it taller, so an
  // earlier reveal left the ask's last lines under it (UI-FIDELITY-R5 D1).
  const revealDeployAsk = step === 'deploy' ? deployFrame?.revealAsk ?? null : null;
  const deploySecondaryRef = React.useRef(deploySecondary);
  deploySecondaryRef.current = deploySecondary;
  const primaryRef = React.useRef(primary);
  primaryRef.current = primary;
  const backRef = React.useRef(back);
  backRef.current = back;
  const closeRef = React.useRef(close);
  closeRef.current = close;


  // In the dialog the card's own title band carries each step's title, purpose and step dots (lab f1src): one title,
  // no second heading under it. As a page, the page header does.
  let heading: Readonly<{ title: string; description: string }> | null = null;
  const header = (title: string, descriptionText: string) => {
    heading = { title, description: descriptionText };
    return dialog ? null : (
      <NavigationBackChromeProvider control={machineOwnsExit ? null : pageBack}>
        <PageHeader title={title} description={descriptionText} alwaysShowTitle />
      </NavigationBackChromeProvider>
    );
  };


  let body: React.ReactNode;
  if (addingMachine && scope) {
    body = (
      <View testID="newApp.addMachine">
        {header(t('newApp.addComputer'), t('newApp.computerNeeded'))}
        {machineHomeMismatch ? (
          <SurfaceStateCard testID="newApp.machineHomeMismatch" kind="unavailable" layout="inline"
            title={t('newApp.machineHomeMismatch')} />
        ) : null}
        <React.Suspense fallback={<SurfaceStateCard kind="loading" layout="inline" title={t('common.loading')} />}>
          <NewAppMachineSetup serverId={scope.serverId} draft={machineCreationDraft}
            onDraftChange={setMachineCreationDraft} onArrived={selectAddedMachine} onCancel={returnFromMachineSetup} />
        </React.Suspense>
      </View>
    );
  } else if (step === 'start') {
    // Lab dt10-what-repo: the step asks its question under the dialog's title band, then one search and three sections
    // of the same tiles, two per line: Your code, From the catalog, and Something new or already built.
    const columns = phone ? 1 : 2;
    body = (
      <>
        {header(t('newApp.startTitle'), t('newApp.startDescription'))}
        {scope ? (
          <View>
            <NewAppCodeSources scope={scope} projectSourceId={props.projectSourceId}
              projectCheckout={scopedCheckout} checkoutSelected={projectCheckoutSelected}
              onSelectCheckout={chooseProjectCheckout}
              value={codeSourceId} onChange={chooseCode} columns={columns}
              chosenRepository={pastedRepository} onChooseRepository={choosePastedRepository}
              query={query} onQueryChange={changeQuery} machineMissingSaid={starterState === 'needsMachine'}
              onConnectGithub={connectGithub} />
          </View>
        ) : null}
        {/* A person's own code comes before the catalog, also when none of it is here yet. */}
        {props.onClone ? (
          <View style={styles.haveCode}>
            <Text variant="meta" style={{ color: theme.colors.text.secondary }}>
              {t('newApp.haveCode')}
            </Text>
            <TextLinkButton
              testID="newApp.clone"
              size="meta"
              label={t('newApp.clone')}
              onPress={() => {
                stepAside();
                props.onClone?.();
              }}
            />
          </View>
        ) : null}
        {/* Lab f1src From the catalog: an app that already exists runs without a repository; the rest is in the Store.
            Reserve the two rows while the catalog read is in flight so content below never jumps; omit only when settled empty. */}
        {(() => {
          if (!scope) return null;
          const catalogLoading = catalogOptions.length === 0 && (appCatalog.loading || (!appCatalog.hasValue && !appCatalog.error));
          const catalogHasFailure = !appCatalog.loading && (appCatalog.sourceFailures.length > 0 || Boolean(appCatalog.error));
          if (catalogOptions.length === 0 && !catalogLoading && !catalogHasFailure) return null;
          return (
            <ItemGroup
              testID="newApp.catalog"
              surface="none"
              title={t('newApp.fromCatalog')}
              action={<TextLinkButton testID="newApp.fromCatalog" size="meta" label={t('newApp.browseCatalog')} onPress={browseCatalog} />}
            >
              <NewAppCatalogReadFailure read={appCatalog} hasVisibleItems={catalogOptions.length > 0} testID="newApp.appCatalogFailure" />
              {catalogOptions.length > 0 || catalogLoading ? (
                <View ref={catalogTilesRef} collapsable={false}>
                  <HappierRadioChoiceList<Door>
                    presentation="rows"
                    theme={pluginTheme}
                    accessibilityLabel={t('newApp.fromCatalog')}
                    value={door}
                    onChange={(next) => {
                      setChosenCatalogApp(catalogApps.find((item) => catalogDoor(item) === next) ?? null);
                      chooseDoor(next);
                    }}
                    options={catalogOptions}
                    loadingRows={catalogLoading ? { count: CATALOG_TILES, leading: true, testID: 'newApp.catalog.loading' } : undefined}
                  />
                </View>
              ) : null}
            </ItemGroup>
          );
        })()}
        {/* Something new or already built: Describe your app (it suggests a starter), an image, a Compose file or a
            folder. Starters themselves are one press away (All starters) or found by the step's search. */}
        {/* All starters leaves the step for the Store's starter kind; with nothing there (no Machine online, or none
            listed) it would open an empty page, so the cause line below stands alone (DESIGN-ACCEPT-OWNED-1202 §1). */}
        <ItemGroup testID="newApp.other" surface="none" title={t('newApp.startNew')}
          action={starterState === 'needsMachine' || starterState === 'empty' ? undefined
            : <TextLinkButton testID="newApp.allStarters" size="meta" label={t('newApp.allStarters')} onPress={browseStarters} />}>
          <View style={styles.startNewStack}>
            <HappierRadioChoiceList<string>
              presentation="rows"
              theme={pluginTheme}
              testIDPrefix="newApp.other"
              accessibilityLabel={t('newApp.startNew')}
              value={door ?? (starter ? starterOption(starter) : null)}
              onChange={(next) => {
                if (next.startsWith('starter:')) {
                  const picked = starter && starterOption(starter) === next ? starter
                    : starters.find(candidate => starterOption(candidate) === next);
                  if (picked) chooseStarter(picked);
                  return;
                }
                chooseDoor(next as Door);
              }}
              options={otherOptions}
            />
            {searchingStarters && starterState === 'loading' ? (
              <SurfaceStateCard testID="newApp.loading" kind="loading" layout="inline" title={t('common.loading')} />
            ) : null}
            {/* One cause, one line: starters are read on a Machine, so a person without one online is offered the
                Add a computer flow that keeps this draft, instead of one Retry card per source. These cause lines stand at
                rest too: they say why All starters and the search have nothing to offer. */}
            {starterState === 'needsMachine' ? (
              <SurfaceStateCard
                testID="newApp.needsMachine"
                kind="unavailable"
                size="line"
                // The way forward follows its sentence while both fit and stands under it, on its edge, when the
                // sentence needs the row: the same rule as an inline state row, never a four-line sentence beside a button.
                lineLayout="after"
                title={t('newApp.startersNeedMachine')}
                reason={t('newApp.startersNeedMachineBody')}
                action={{ label: t('newApp.auto.addMachine'), onPress: addComputer }}
              />
            ) : null}
            {starterState === 'results' ? <NewAppCatalogReadFailure read={starterCatalog}
              hasVisibleItems={starters.length > 0} testID="newApp.catalogFailure" /> : null}
            {starterState === 'empty' ? (
              // Inside the picker an empty group is one quiet line; Describe your app above stays the way to start.
              <EmptyState testID="newApp.startersEmpty" layout="line" title={t('newApp.noStarters')} />
            ) : null}
          </View>
        </ItemGroup>
      </>
    );
  } else if (step === 'deploy' && deploySource && lifetime) {
    const named = deployFrame?.source?.title ?? null;
    const name = deployFrame?.appName ?? null;
    const target = deployFrame?.runsOn?.title ?? null;
    // Each deploy step asks its question as the step's own heading under the dialog's title band (lab deploy-target-step-1129
    // dt8–dt12: "Where should storefront run?", then Setup names what it makes); Back is the way to an earlier answer.
    const setupHeading = deployFrame?.runsOn?.heading ?? null;
    const [title, description] = deployStep === 'configure'
      // Setup says where the app goes, or what its press does when that is not a plain deploy ("Add a build trigger to
      // field-guide", R3 D1); a field label is never a noun in it (R3 D7).
      ? [setupHeading ?? (name && target ? t('newApp.deploy.setupTitle', { name, target: keepNewAppFactsTogether(target) })
        : t('newApp.deploy.setupTitleUnnamed')), '']
      : [name ? t('newApp.deploy.whereTitle', { name }) : t('newApp.deploy.whereTitleUnnamed'), t('newApp.deploy.whereSub')];
    const repositoryName = deploySource.kind === 'repository' ? named ?? deploySource.projectName ?? null : null;
    // A repository kept from a pasted link makes a Project named like the app, so Where's question already names it
    // (R6 D14); only a Project other than the one the wizard opened from is worth saying.
    const repositoryProject = deploySource.kind !== 'repository' || deploySource.createdProjectName ? null
      : repositoryName && props.projectSourceId && props.projectSourceId !== deploySource.projectSourceId
        ? t('newApp.deploy.repositoryProject', { project: repositoryName }) : null;
    // Where says which Project it lands in; Setup carries no sub (lab dt12): its cards say what goes where.
    const heroDescription = deployStep === 'configure' ? (deployFrame?.runsOn?.lead ?? '') : [description, repositoryProject].filter(Boolean).join(' ');
    // After the press the sheet's head says what happens to the app: the deploy card's run heading while it runs or once it
    // stopped ("Deploying storefront" / "vps-ams deploys main at b81e0d4", lab f-e1, f-e9), then the result, "storefront is
    // live" over what went where ("Production on vps-ams", f-e15; UI-FIDELITY-R3 R3-7). The card draws no heading of its own
    // (UI-FIDELITY-R4 R4-3).
    const runHead = deployFrame?.runHead ?? null;
    const handoffPhase = deployFrame?.handoff?.phase ?? null;
    const bandTitle = runHead?.title ?? (name && handoffPhase === 'live' ? t('newApp.deploy.liveTitle', { name })
      : name && handoffPhase === 'deploying' ? t('newApp.deploy.liveDeploying', { name }) : t('newApp.title'));
    // A Compose, image or catalog run has no branch to say in its lead, so its head says what went where instead (R5 D3).
    const bandSubtitle = runHead?.lead ?? deployFrame?.route ?? '';
    body = (
      <View testID="newApp.deploy">
        {header(deployHandedOff ? bandTitle : title, deployHandedOff ? bandSubtitle : heroDescription)}
        <React.Suspense fallback={<SurfaceStateCard kind="loading" layout="inline" title={t('common.loading')} />}>
          <NewAppDeploySteps serverId={lifetime.scope.serverId} lifetime={lifetime} source={deploySource} machine={scopedMachine}
            projectSourceId={props.projectSourceId ?? null} phone={phone} steps={deploySteps} setupActive={deployStep === 'configure'} onLeave={stepAside} />
        </React.Suspense>
      </View>
    );
  } else if (step === 'auto') {
    const recommending = auto.view.kind === 'recommendations';
    const chosenCard = auto.view.kind === 'recommendations' ? auto.view.cards.find((card) => card.id === auto.chosenCardId) ?? null : null;
    body = adjustingNow && auto.chosen && chosenCard ? (
      <>
        {header(t('newApp.auto.adjustTitle'), t('newApp.auto.adjustDescription'))}
        <React.Suspense fallback={<SurfaceStateCard kind="loading" layout="inline" title={t('common.loading')} />}>
          <NewAppAutoAdjust chosen={auto.chosen} title={chosenCard.title}
            source={auto.view.kind === 'recommendations' ? auto.view.source : null}
            note={adjustNote} onNoteChange={setAdjustNote} adjust={auto.adjustChosen}
            onEditDescription={auto.backToDescription} phone={phone} />
        </React.Suspense>
      </>
    ) : (
      <>
        {recommending
          ? header(t('newApp.auto.recommendationsTitle'), t('newApp.auto.recommendationsDescription', {
              count: auto.view.kind === 'recommendations' ? auto.view.cards.length : 0 }))
          : header(t('newApp.auto.title'), t(auto.view.kind === 'questions' ? 'newApp.auto.questionsDescription' : 'newApp.auto.description'))}
        <React.Suspense fallback={<SurfaceStateCard kind="loading" layout="inline" title={t('common.loading')} />}>
          <NewAppAutoStep
            view={auto.view}
            description={auto.description}
            onDescriptionChange={auto.setDescription}
            chosenCardId={auto.chosenCardId}
            onChooseCard={auto.chooseCard}
            onEditDescription={auto.backToDescription}
            onTryAgain={auto.suggest}
            onChooseStarter={back}
            onQuestionState={setQuestionAnswers}
            phone={phone}
          />
        </React.Suspense>
      </>
    );
  } else if (step === 'describe') {
    body = (
      <>
        {/* A chosen starter names this step; Describe your app is the other way in, not this one (PAGE-ACCEPT-176 R8-D8). */}
        {/* After a suggested setup the words are given: the step creates that setup, named by its starter when it has
            one (DESIGN-ACCEPT-2 batch 5). */}
        {header(starter?.title ?? t(suggestion ? 'newApp.createTitle' : 'newApp.describeTitle'),
          t(suggestion ? 'newApp.createDescription' : 'newApp.describeDescription'))}
        <ItemGroup surface="none" header="none">
          <FieldTextInput
            testID="newApp.description"
            value={description}
            onChangeText={setDescription}
            accessibilityLabel={t('newApp.describeLabel')}
            placeholder={t('newApp.describePlaceholder')}
            multiline
            minLines={phone ? 5 : 4}
            growWithText
            autoFocus={!devicePhone}
          />
        </ItemGroup>
        <ItemGroup>
          <Item
            testID="newApp.name"
            title={t('newApp.name')}
            accessoryLayout="adaptive"
            showChevron={false}
            rightElement={
              <FieldTextInput
                testID="newApp.nameField"
                value={name}
                onChangeText={setName}
                accessibilityLabel={t('newApp.name')}
                placeholder={t('newApp.namePlaceholder')}
              />
            }
          />
          <Item
            testID="newApp.repository"
            title={t('newApp.codeLivesOn')}
            showChevron={false}
            subtitle={codeLivesOnLine}
            subtitleLines={0}
            {...(forgeChoice ? { accessoryLayout: 'adaptive' as const } : {})}
            rightElement={forgeChoice ?? forgeRepair}
            bottomElement={forgeOwnerChoice ? (
              <View style={styles.repositoryOwnerRow}>
                <Item
                  testID="newApp.repositoryOwner"
                  title={t('files.sourceControlOperations.update.publishRepository.ownerLabel')}
                  accessoryLayout="adaptive"
                  fieldAccessory
                  showChevron={false}
                  showDivider={false}
                  rightElement={forgeOwnerChoice}
                />
              </View>
            ) : undefined}
          />
          {forgeFailure ? (
            <AttentionBanner testID={forge.catalogFailure ? 'newApp.forge.catalogUnavailable' : 'newApp.forge.describeUnavailable'}
              tone="warning" announce="status" title={t('common.unavailable')} details={[forgeFailure]}
              {...(forge.catalogFailure
                ? { action: { label: t('newApp.retry'), onPress: forge.retryCatalog, testID: 'newApp.forge.catalogRetry' } }
                : {})} />
          ) : null}
          {forgeChoice && forgeRepair ? (
            <View style={styles.forgeRepair}>{forgeRepair}</View>
          ) : null}
          {machines.length === 0 ? (
            <Item
              testID="newApp.machine"
              title={t('newApp.builtBy')}
              subtitle={t('newApp.computerNeeded')}
              subtitleLines={0}
              showChevron={false}
              rightElement={
                <RoundButton
                  testID="newApp.addComputer"
                  size="small"
                  display="inverted"
                  title={t('newApp.addComputer')}
                  onPress={addComputer}
                />
              }
            />
          ) : (
            // The folder is the app's own checkout under the Machine's projects folder, so only the Machine is asked.
            <SessionMachineField
              testID="newApp.machine"
              serverId={scope?.serverId ?? ''}
              machines={machines}
              machineId={effectiveMachineId}
              proposed={machineId === null}
              title={t('newApp.builtBy')}
              {...(homeDir && repositoryName
                ? { subtitle: formatPathRelativeToHome(`${projectCheckoutParentPath(homeDir)}/${repositoryName}`, homeDir) }
                : {})}
              onSelectMachine={(next) => setMachineId(next.id)}
            />
          )}
        </ItemGroup>
        {starter ? (
          <ItemGroup>
            <ExpandableItem
              expanded={detailsOpen}
              onExpandedChange={setDetailsOpen}
              header={({ headerProps }) => (
                <Item
                  {...headerProps}
                  testID="newApp.details"
                  title={t('newApp.details')}
                  detail={starter.appMetadata?.tags?.join(' · ') ?? ''}
                />
              )}
            >
              <View>
                <Item
                  mode="info"
                  title={t('newApp.detailStarter')}
                  detail={starter.title}
                  showChevron={false}
                />
                <Item
                  mode="info"
                  title={t('newApp.detailBranch')}
                  detail="main"
                  showChevron={false}
                />
              </View>
            </ExpandableItem>
          </ItemGroup>
        ) : null}
      </>
    );
  } else {
    const appName = name.trim() || repositoryName;
    body = receiptUnavailable ? (
      <>
        {header(t('newApp.title'), '')}
        {scopeBindingState.resolution.kind === 'resolving'
          ? <SurfaceStateCard kind="loading" layout="inline" title={t('common.loading')} />
          : <SurfaceStateCard kind="unavailable" layout="inline" title={t('inbox.actionOperations.unavailableDescription')} />}
      </>
    ) : (
      <>
        {create?.kind === 'projectReady'
          ? header(t('newApp.readyTitle'), t(create.draftOpened ? 'newApp.readyDraftDescription' : 'newApp.readyDescription'))
          : starterReceipt ? header(t('newApp.title'), '') : header(
              t('newApp.creatingTitle', { name: appName }),
              // After a stop, the purpose line says what is already done; the card says what stopped.
              create?.kind === 'failed'
                ? t(create.repositoryCreated ? 'newApp.failedKept' : 'newApp.failedNothing')
                : t('newApp.creatingDescription'),
            )}
        {create?.kind === 'projectReady' ? null : create?.kind === 'failed' ? (
          <SurfaceStateCard
            testID="newApp.failed"
            kind="error"
            layout="inline"
            title={t('newApp.failedTitle')}
            reason={create.remediation ?? undefined}
            diagnosticCode={create.code}
          />
        ) : create?.kind === 'outcomeUnknown' ? (
          <AttentionBanner
            testID="newApp.unknown"
            tone="warning"
            placement="page-section"
            title={t('newApp.outcomeUnknown')}
            action={
              create.repositoryUrl
                ? {
                    label: t('newApp.checkRepository'),
                    onPress: () => {
                      if (!starterReceipt || lifetime?.isCurrent()) void openExternalUrl(create.repositoryUrl!);
                    },
                  }
                : null
            }
          />
        ) : (
          <React.Suspense fallback={<SurfaceStateCard kind="loading" layout="inline" title={t('common.loading')} />}>
            <NewAppMakingSteps opening={madeAndOpening} codeLivesOn={owner.kind === 'ready' ? codeLivesOnLine : null} />
          </React.Suspense>
        )}
      </>
    );
  }

  const settledHeading = heading as Readonly<{ title: string; description: string }> | null;
  // Each step, and each settled phase of Describe your app, is its own screen. The starter step holds the card's full
  // bound from its first frame, so its sections settle inside it (PAGE-ACCEPT-176 R8-D8). The source step fits its
  // three compact sections (lab dt10-what-repo; DESIGN-ACCEPT-WIZARD-R6 D1). Describe your app's answers and Making fit
  // their content: a short answer never sits above an empty dialog, and a screen keeps its height while the person
  // acts in it (DESIGN-ACCEPT-4 K1). The deploy steps hug their content too (lab dt12; DESIGN-REVIEW-WIZARD-1130 D5):
  // Where's tiles and Setup's map keep their places while their reads settle, so the card never sits over an empty band.
  const fitsContent = !addingMachine && step !== 'describe';
  const screenKey = step === 'auto' ? `auto:${adjustingNow ? 'adjust' : autoKind}`
    : step === 'create' ? `create:${making ? 'making' : create?.kind ?? 'making'}`
    // Once the press made something and was refused, the hand-off is its own screen: it fits what happened instead of
    // keeping Setup's height over an empty band (DESIGN-ACCEPT-WIZARD-1201 #1). While the deploy ask is open nothing was
    // refused: it stays on Setup's screen, or the card would go back to the top of the form and hide the ask.
    : deployStep === 'configure' && deployFrame?.created && !deployFrame.revealAsk ? 'deploy:handoff'
    // The result is a screen of its own: it fits what it says, once, instead of keeping the run's height (R6-LIVE N8).
    : deployStep === 'deploying' && deployFrame?.handoff && deployFrame.handoff.phase !== 'deploying' ? 'deploy:result'
    : deployStep ? `deploy:${deployStep}` : step;
  const headingTitle = settledHeading?.title ?? t('newApp.title');
  const headingDescription = settledHeading?.description || null;
  const latestSessionDraftRef = React.useRef<{
    scopeKey: string | null;
    skipSave: boolean;
    query: string;
    codeSource: Readonly<{ id: string; name: string | null }> | null;
    door: Door | null;
    catalogApp?: RegistryCatalogItemSummary | null;
  }>({ scopeKey: draftScopeKey, skipSave: false, query, codeSource, door });
  latestSessionDraftRef.current = {
    scopeKey: draftScopeKey,
    skipSave: deployHandedOff || Boolean(deployFrame?.savedNote) || create?.kind === 'projectReady',
    query,
    codeSource,
    door,
    catalogApp: chosenCatalogApp && catalogDoor(chosenCatalogApp) === door ? chosenCatalogApp : null,
  };
  React.useEffect(() => () => {
    const latest = latestSessionDraftRef.current;
    if (!latest.scopeKey) return;
    if (latest.skipSave) {
      resetNewAppSessionDraft(latest.scopeKey);
      return;
    }
    writeNewAppSessionDraft(latest.scopeKey, {
      query: latest.query,
      codeSource: latest.codeSource,
      door: latest.door,
      catalogApp: latest.catalogApp ?? null,
    });
  }, []);
  const startOver = React.useCallback(() => {
    userInteractedRef.current = true;
    if (draftScopeKey) resetNewAppSessionDraft(draftScopeKey);
    registrySearch.cancel();
    setRestoredFromClosed(false);
    setQuery('');
    setSearch('');
    setProjectCheckoutSelected(false);
    setCodeSource(null);
    setDoor(null);
    setChosenCatalogApp(null);
    setPastedRepository(null);
    setPickedStarter(null);
    setAppliedSuggestion(null);
    setStep('start');
  }, [draftScopeKey, registrySearch]);
  const footerNoteForDialog = restoredFromClosed && step === 'start' && !addingMachine
    ? t('newApp.deploy.keptFromBeforeClosed')
    : footerNote;
  const footerNoteActionForDialog = restoredFromClosed && step === 'start' && !addingMachine
    ? { label: t('newApp.deploy.startOver'), testID: 'newApp.startOver', onPress: startOver }
    : null;
  const dialogChrome = React.useMemo(
    () =>
      dialog
        ? {
            kind: 'card' as const,
            header: 'question' as const,
            contentReady: true,
            screenKey,
            scrollHost: fitsContent ? 'bounded' as const : 'body' as const,
            ...(showBack ? {
              back: {
                testID: 'newApp.back',
                title: t('common.back'),
                onPress: () => backRef.current(),
              },
            } : {}),
            title: headingTitle,
            subtitle: headingDescription,
            headerTop: (
              <WizardStepDots
                kind="flow"
                currentStepIndex={deployHandedOff ? Math.max(0, stepCount - 1) : stepIndex}
                stepCount={stepCount}
                complete={deployHandedOff}
              />
            ),
            footer: <>
              <HappierNodeOutletView outlet={footerLogOutlet} render={lead => ownServerLive && deploySecondary && primary ? (
                <NewAppDeployResultFooter
                  lead={lead}
                  openEnvironment={{ testID: deploySecondary.testID, onPress: () => deploySecondaryRef.current?.press() }}
                  done={{ testID: primary.testID, onPress: () => primaryRef.current?.onPress() }}
                />
              ) : (
                <ModalCardFooterActions
                  lead={lead}
                  note={footerNoteForDialog}
                  noteAction={footerNoteActionForDialog}
                  status={footerStatus}
                  statusTestID="newApp.footerStatus"
                >
                  {autoSecondary?.map((action) => (
                    <RoundButton key={action.testID} testID={action.testID} display="inverted"
                      title={action.title} loading={action.loading ?? false} disabled={action.disabled ?? false} onPress={action.onPress} />
                  ))}
                  {deploySecondary ? (
                    <RoundButton testID={deploySecondary.testID} display="secondary" title={deploySecondary.title}
                      loading={deploySecondary.loading ?? false} disabled={deploySecondary.disabled ?? false}
                      onPress={() => deploySecondaryRef.current?.press()} />
                  ) : null}
                  {primary ? (
                    <RoundButton
                      testID={primary.testID}
                      title={primary.title}
                      disabled={primary.disabled}
                      loading={'loading' in primary ? primary.loading : false}
                      onPress={() => primaryRef.current?.onPress()}
                    />
                  ) : null}
                </ModalCardFooterActions>
              )} />
              <DeployAskReveal reveal={revealDeployAsk} phone={phone} />
            </>,
          }
        : null,
    [
      dialog,
      deploySecondary?.title,
      deploySecondary?.testID,
      deploySecondary?.loading,
      deploySecondary?.disabled,
      ownServerLive,
      revealDeployAsk,
      phone,
      deployStep,
      deployHandedOff,
      footerNote,
      footerStatus,
      primary?.disabled,
      primary && 'loading' in primary ? primary.loading : false,
      primary?.testID,
      primary?.title,
      step,
      autoKind,
      screenKey,
      fitsContent,
      autoStop,
      adjustingNow,
      adjustNote.trim() === '',
      showBack,
      addingMachine,
      stepIndex,
      stepCount,
      headingTitle,
      headingDescription,
      footerNoteForDialog,
      footerNoteActionForDialog,
      footerLogOutlet,
    ],
  );
  useModalCardChrome(props.setChrome, dialogChrome);

  return (
    <ServerCredentialAccountScopeBindingProvider serverId={targetServerId} state={scopeBindingState}>
      <View testID="newApp" style={dialog ? undefined : styles.root} onLayout={(event) => {
        const width = Math.round(event.nativeEvent.layout.width);
        setBodyWidth((current) => current === width ? current : width);
      }}>
        {/* Starters need each installation's registry sources, not every plugin's UI (cold open: ~75 serial frames).
            The auto step's catalog read waits on the same sources, so it keeps them read. */}
        <PluginSurfaceProjectionDemand accountScope={scope} presents="allInstallations" sections={REGISTRY_SOURCE_PROJECTION_SECTIONS}
          enabled={step === 'start' || step === 'auto'} />
        {dialog ? (
          // The card scrolls the body, so no ItemList starts the contained list scope here: its sections stand on the
          // flow gutter with the fields and footer, never a section inset further in (deploy-flow-final f-b1–f-e15).
          <ListPresentationProvider value="page" pageInsets="contained">
            <PageFrame testID="newApp.body" content="sections" style={{ paddingHorizontal: flowGutter, paddingBottom: 0 }}>
              <RoundButtonSizeScope size="normal">{body}</RoundButtonSizeScope>
            </PageFrame>
          </ListPresentationProvider>
        ) : (
          <ItemList ref={bodyScrollRef} testID="newApp.body" style={styles.list}>{body}</ItemList>
        )}
        {dialog || (!primary && !autoSecondary && !making) ? null : (
          <KeyboardStickyFooter>
            {/* On a wide page the bar's contents stand on the page's content column (QA #35), not across the pane. */}
            <PagePinnedBar style={phone ? styles.phoneFooter : [styles.wideFooter, { maxWidth: pageMaxWidth }]}>
              {footerStatus ?? footerNote ? (
                <Text
                  testID={footerStatus ? 'newApp.footerStatus' : undefined}
                  variant="meta"
                  numberOfLines={footerStatus ? 2 : 1}
                  style={{ color: theme.colors.text.secondary }}
                >
                  {footerStatus ?? footerNote}
                </Text>
              ) : null}
              {/* The secondary and the primary stand together on the right (jdF lab footers); only the note leads. */}
              <View style={phone ? styles.phoneFooterActions : styles.wideFooterActions}>
                {autoSecondary?.map((action) => (
                  <RoundButton key={action.testID} testID={action.testID} size="normal" display="inverted"
                    style={phone ? styles.phoneFooterAction : undefined}
                    title={action.title} loading={action.loading ?? false} disabled={action.disabled ?? false} onPress={action.onPress} />
                ))}
                {deploySecondary ? (
                  <RoundButton testID={deploySecondary.testID} size="normal" display="secondary"
                    style={phone ? styles.phoneFooterAction : undefined}
                    title={deploySecondary.title} loading={deploySecondary.loading ?? false} disabled={deploySecondary.disabled ?? false}
                    onPress={deploySecondary.press} />
                ) : null}
                {primary ? (
                  <RoundButton
                    testID={primary.testID}
                    size="normal"
                    style={phone ? styles.phoneFooterAction : undefined}
                    title={primary.title}
                    disabled={primary.disabled}
                    onPress={primary.onPress}
                  />
                ) : null}
              </View>
              <DeployAskReveal reveal={revealDeployAsk} phone={phone} />
            </PagePinnedBar>
          </KeyboardStickyFooter>
        )}
      </View>
    </ServerCredentialAccountScopeBindingProvider>
  );
});

/**
 * Drawn with the footer that answers the deploy ask: it reveals the ask once that footer stands, and again when the card
 * becomes a phone's sheet (or leaves it), which recomposes the body above the ask.
 */
function DeployAskReveal(props: Readonly<{ reveal: (() => void) | null; phone: boolean }>) {
  const { reveal, phone } = props;
  const phoneSheet = useIsBottomSheet();
  React.useLayoutEffect(() => { reveal?.(); }, [reveal, phone, phoneSheet]);
  return null;
}

function NewAppCatalogReadFailure(props: Readonly<{
  read: ReturnType<typeof useStarterList>;
  hasVisibleItems: boolean;
  testID: string;
}>) {
  const { read } = props;
  // The listing already carries the failing source's name. The rows it still serves take precedence over empty-state copy.
  if (read.loading) return null;
  const failures = read.sourceFailures.map(failure => ({ key: failure.sourceId,
    ...registrySourceFailureLine(failure, failure.sourceTitle ?? t('capabilities.store.unnamedCatalog')), onRetry: failure.onRetry }));
  if (failures.length > 0) return <RegistrySourcesUnavailable size="line" failures={failures} showHiddenNote={!props.hasVisibleItems}
    testID={failures.length === 1 ? `${props.testID}:${failures[0]!.key}` : props.testID} />;
  // A failed refresh over items still shown hides nothing: the line would say their items are hidden above them
  // (PAGE-ACCEPT-176 R3-D3). The Store keeps the refresh failure and its Retry; here the tiles stand.
  if (!read.error || read.sourceFailures.length > 0 || props.hasVisibleItems) return null;
  return <RegistrySourcesUnavailable size="line" testID={props.testID} failures={[{
    key: 'index', allSources: true, ...registrySourceFailureLine({ status: read.status }, null), onRetry: read.refresh,
  }]} />;
}

/** The line under a forge in Code lives on's menu: where the repository would go, or nothing while it is checked. */
function forgeOptionLine(owner: ForgeOwnerFact | undefined, repositoryName: string): { subtitle?: string } {
  return owner?.kind === 'ready' ? { subtitle: `${owner.owner}/${repositoryName || '…'}` } : {};
}

/** The chosen suggestion while the draft is still its setup: its starter, or no starter for a scratch setup. */
function suggestionForDraft(chosen: NewAppAutoChosen | null, selection: StarterReference | null): NewAppAutoChosen | null {
  if (!chosen) return null;
  const reference = suggestedStarterReference(chosen);
  const applies = chosen.recommendation.source.kind === 'scratch'
    ? selection === null
    : reference !== null && selection?.itemId === reference.itemId && selection.sourceId === reference.sourceId;
  return applies ? chosen : null;
}

/** Recover the selected catalog entry from the suggestion's own snapshot. */
function suggestedStarterReference(chosen: NewAppAutoChosen): StarterReference | null {
  const source = chosen.recommendation.source;
  if (source.kind !== 'starter') return null;
  const item = chosen.catalog.starters.find((starter) => starter.id === source.starterId);
  return { itemId: item?.itemId ?? source.starterId, sourceId: item?.sourceId };
}

/**
 * A deploy step's question under the dialog's title band (lab deploy-target-step-1129 dt8–dt12 `m8-hero`): the page
 * title's role and the page description's, on the dialog's content edge, one section gap above the step's first section.
 */
function NewAppStepHeading(props: Readonly<{ title: string; description: string | null; testID: string }>) {
  const { theme } = useUnistyles();
  const pluginTheme = React.useMemo(() => projectPluginUiTheme(theme), [theme]);
  return (
    <ItemGroup surface="none" header="none">
      <BareSectionContent>
        <View testID={props.testID} style={styles.stepHeading}>
          <Text accessibilityRole="header" variant="title" emphasis="semiBold" style={{ color: theme.colors.text.primary }}>{props.title}</Text>
          {props.description ? <Text variant="reading" style={{ color: theme.colors.text.secondary }}>{props.description}</Text> : null}
        </View>
      </BareSectionContent>
    </ItemGroup>
  );
}

const styles = StyleSheet.create((theme) => ({
  stepHeading: { gap: theme.space.s4 },
  root: { flex: 1 },
  list: { flex: 1 },
  // The line stands on the section titles' edge, as the lab's callout does.
  haveCode: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.space.s8,
    paddingTop: theme.space.s4,
  },
  // The lab sets the run-existing row a clear step below the gallery, not tight under its captions.
  ways: { gap: theme.space.s8, paddingTop: theme.space.s20, paddingHorizontal: theme.space.s16 },
  waysEntries: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.s8 },
  forgeRepair: { alignItems: 'flex-end', paddingHorizontal: theme.space.s16, paddingBottom: theme.space.s12 },
  repositoryOwnerRow: { marginHorizontal: -PAGE_LIST_METRICS.rowPaddingHorizontalPx },
  startNewStack: { gap: theme.space.s8 },

  phoneFooter: { gap: theme.space.s8 },
  // One row of actions, as the lab's phone footers (jdF-autoNoAgentp): at short heights a stacked pair covered the
  // step's notice (DESIGN-ACCEPT-4 N1). Actions that don't fit side by side still wrap to a second row.
  phoneFooterActions: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.s8 },
  phoneFooterAction: { flexGrow: 1 },
  wideFooterActions: { flexDirection: 'row', alignItems: 'center', gap: theme.space.s12, marginLeft: 'auto', flexShrink: 0 },
  wideFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.space.s12,
    width: '100%', marginHorizontal: 'auto' },
}));
