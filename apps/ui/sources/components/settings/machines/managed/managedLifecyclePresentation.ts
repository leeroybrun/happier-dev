import { getPreferredLanguage, t } from '@/text';
import { formatCalendarDate } from '@/utils/datetime/cachedIntlFormatters';
import { formatAsOfTime } from '@/utils/time/formatAsOfTime';
import type { ManagedCost } from '@happier-dev/protocol/machines/managed/managedConfigurationV1';
import type { ProviderNativeOptionFactsV1, ProviderObservationV1 } from '@happier-dev/protocol/machines/managed/providerFactsV1';
import type { ManagedMachineInputRuntimeV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { canStartAsleepManagedMachine, type ManagedAsleepWake } from '@/sync/domains/pending/managedWakeProjection';
import { formatCloudComputerHoursReset } from './cloudComputerPresentation';
import { formatRetentionDuration } from './managedRetentionPresentation';

/**
 * Every state a created machine can be in that needs words (plans 50/52, lab `m-life`): its cause in
 * the common vocabulary, interpolated from descriptor and observation facts, and its one real next
 * step. Never "deleted", "stopped" or "free" on a guess: accepted is not observed, unknown is not absent.
 * The caller supplies the observed state; this module only names it.
 */
export type ManagedLifecycleState =
  | Readonly<{ kind: 'creationWaiting'; name: string }>
  /** A submitted create the provider has not bound yet, while its acquire runs. */
  | Readonly<{ kind: 'creating'; name: string }>
  /** Provider calls run where the account lives; nothing is created until that machine is back. */
  | Readonly<{
      kind: 'controllerWaiting';
      name: string;
      controller: string;
      provider: string;
    }>
  | Readonly<{ kind: 'creationDisabled' }>
  /** `sandbox`: its computer runs it, so Happier never connects from inside it and there is nothing to wait for. */
  | Readonly<{ kind: 'resourceReady'; sandbox?: true; observedPower?: NonNullable<ProviderObservationV1['power']> }>
  /** Nobody uses it, but the Home can't turn it off: it is still on. */
  | Readonly<{ kind: 'stopRefused'; cause: string }>
  | Readonly<{ kind: 'observationUnavailable' }>
  | Readonly<{ kind: 'creationCanceledCleanup'; cost?: ManagedCost }>
  /** Canceled before any resource was made: nothing exists, so nothing "no longer exists". */
  | Readonly<{ kind: 'creationCanceled'; refusal?: string }>
  /** Creation settled without a bound native resource. */
  | Readonly<{ kind: 'notCreated'; refusal?: string }>
  | Readonly<{ kind: 'stopPending' }>
  | Readonly<{ kind: 'powerPending'; name: string; state: string }>
  /**
   * Asleep with its storage kept; `wake` says what starts it again, from the wake owner. `startWaiting`: a Start is
   * already waiting for the person (the approval owner's open Start Ask), so the row opens it instead of asking again.
   */
  | Readonly<{ kind: 'stoppedStorage'; wake?: ManagedAsleepWake; startWaiting?: boolean; diskDeletionAt?: number;
      /** Why the last Start did not happen, in the app's words. */
      refusal?: string;
      /** When the Home deletes the stopped machine and its files. */
      deleteAt?: number }>
  | Readonly<{ kind: 'storageUnknown' }>
  /** `deletedAt`: when a Delete the person asked for was seen to have ended it. `deletable`: its access to the Home hasn't ended yet. */
  | Readonly<{ kind: 'absent'; deletedAt?: number; deletable?: true }>
  /** Its provider doesn't find it with the connection as it is now. Another account's key says that of a computer that still runs. */
  | Readonly<{ kind: 'notFound'; provider?: string }>
  | Readonly<{ kind: 'expired' }>
  | Readonly<{ kind: 'volumeLost' }>
  | Readonly<{ kind: 'nativeExpiry'; provider: string; at: number }>
  | Readonly<{ kind: 'configuredLimits'; provider: string; lifetimeMs: number; idleMs?: number }>
  | Readonly<{ kind: 'unsupported'; provider: string; effect: string }>
  | Readonly<{ kind: 'busy' }>
  | Readonly<{ kind: 'activityUnknown' }>
  | Readonly<{ kind: 'draining' }>
  | Readonly<{ kind: 'cleanupPending'; reason?: string; cost?: ManagedCost; /** Its Delete failed: whose. */ failedName?: string }>
  /** The Home is still deleting it. */
  /** `refusal`: why the Home gave up making it, so it removes what is left. */
  | Readonly<{ kind: 'deleting'; refusal?: string; /** Nobody has asked the provider yet: its managing computer will, or only the person can. */ notStarted?: 'manager' | 'person' }>
  /** `keyMayHaveChanged`: the provider doesn't find it, which another team's key says of every machine. */
  /** `keyUnavailable`: Happier has no key for it now, in the words that say what to do. */
  | Readonly<{ kind: 'cleanupUnknown'; keyMayHaveChanged?: true; keyUnavailable?: string }>
  /** Happier no longer tries to delete it: what may be left at the provider is for the person to delete. */
  | Readonly<{ kind: 'cleanupManual'; provider?: string }>
  | Readonly<{ kind: 'providerRemoved'; provider: string }>
  | Readonly<{
      kind: 'providerUnreachable';
      provider: string;
      checkedAt: number;
    }>
  | Readonly<{ kind: 'credentialRefused' }>
  | Readonly<{ kind: 'localMissing'; controller: string }>
  | Readonly<{ kind: 'controllerRequired'; controller: string }>
  | Readonly<{ kind: 'stoppedCharges'; charges: string }>
  | Readonly<{ kind: 'resumeUnsupported' }>
  | Readonly<{ kind: 'mayExist'; name: string }>;

export function describeManagedNativePower(power: NonNullable<ProviderObservationV1['power']>): string {
  return power === 'unknown' ? t('status.unknown') : t(`managedMachines.detail.power.${power}`);
}

export type ManagedLifecycleAction =
  /** Opens the Ask already waiting in Inbox for this resource (its cleanup Delete, or a Start waiting for you). */
  | 'review'
  | 'start'
  | 'checkNow'
  | 'tryAgain'
  | 'openProvider'
  | 'reinstall'
  | 'remove'
  | 'reconnect'
  | 'createAnother'
  | 'deleteNow'
  | 'cancel'
  | 'change';

export type ManagedLifecyclePresentation = Readonly<{
  /** `pending` draws the activity mark: something was requested and is not yet observed. */
  tone: 'neutral' | 'pending' | 'warning' | 'danger';
  /** What went wrong, in one sentence: the only part a warning or failure tints. */
  cause?: string;
  /** The state or the next step, said plainly after the cause. */
  detail?: string;
  /** The cause and detail as one sentence pair, for one-line consumers. */
  line: string;
  /** A word for a narrow one-line rail, where the line would truncate; absent where the line is already short. */
  word?: string;
  actions: readonly ManagedLifecycleAction[];
  /**
   * A state that blocks use or leaves billing uncertain speaks as the page's banner, titled with the
   * state; every other state is a fact on the resource's own row.
   */
  banner?: Readonly<{ title: string }>;
}>;

/** An action that ends the resource: drawn as the destructive way and placed after every other (TH MB-3). */
export function isManagedLifecycleActionDestructive(action: ManagedLifecycleAction): boolean {
  return action === 'deleteNow';
}

/**
 * The one destructive action a machine still being created offers (TH MB-6). Once a resource is bound and its
 * provider can delete it, Delete is that action (it ends the same resource "Cancel creation" would, through its
 * review); before anything is bound, Cancel creation is the only way to end it. A page never shows both.
 */
export function resolveManagedDestructiveAction(machine: Readonly<{ allocation: string; deleteSupported: boolean }>): 'cancelCreation' | 'delete' {
  return machine.allocation === 'bound' && machine.deleteSupported ? 'delete' : 'cancelCreation';
}

/** The retained creation receipt owns configured limits; a native expiry supersedes them. */
export function resolveManagedNativeEndState(input: Readonly<{
  provider: string;
  nativeExpiry?: number;
  finiteOnly?: boolean;
  duration?: ProviderNativeOptionFactsV1['duration'];
}>): Extract<ManagedLifecycleState, { kind: 'nativeExpiry' | 'configuredLimits' }> | null {
  if (input.nativeExpiry !== undefined) return { kind: 'nativeExpiry', provider: input.provider, at: input.nativeExpiry };
  if (!input.finiteOnly || !input.duration) return null;
  return { kind: 'configuredLimits', provider: input.provider, lifetimeMs: input.duration.afterMs,
    ...(input.duration.idleAfterMs === undefined ? {} : { idleMs: input.duration.idleAfterMs }) };
}

function present(
  tone: ManagedLifecyclePresentation['tone'],
  text: Readonly<{ cause?: string; detail?: string }>,
  actions: readonly ManagedLifecycleAction[],
  banner?: ManagedLifecyclePresentation['banner'],
): ManagedLifecyclePresentation {
  return {
    tone,
    ...(text.cause ? { cause: text.cause } : {}),
    ...(text.detail ? { detail: text.detail } : {}),
    line: [text.cause, text.detail].filter(Boolean).join(' '),
    actions,
    ...(banner ? { banner } : {}),
  };
}

export function describeManagedLifecycleState(
  state: ManagedLifecycleState,
): ManagedLifecyclePresentation {
  switch (state.kind) {
    case 'creationDisabled':
      return present(
        'neutral',
        { detail: t('managedMachines.creation.disabledDetail') },
        ['change'],
        { title: t('managedMachines.creation.disabledTitle') },
      );
    case 'creationWaiting':
      // The page says what it waits for; a row's one word agrees with it, never "Nothing created" (TH D-J).
      return { ...present(
        'neutral',
        { detail: t('managedMachines.inspect.notCreated') },
        [],
      ), word: t('managedMachines.creation.waitingShort') };
    case 'creating':
      // A row's status cell says the state in one word, the page its sentence (TH D3).
      return { ...present(
        'pending',
        { detail: t('managedMachines.creation.creating', { name: state.name }) },
        [],
      ), word: t('managedMachines.creation.creatingShort') };
    case 'controllerWaiting':
      return present(
        'neutral',
        {
          detail: t('managedMachines.controller.waitingDetail', {
            provider: state.provider,
            controller: state.controller,
            name: state.name,
          }),
        },
        ['cancel'],
        {
          title: t('managedMachines.controller.waiting', {
            controller: state.controller,
          }),
        },
      );
    case 'resourceReady':
      return present(
        'neutral',
        { detail: state.observedPower ? describeManagedNativePower(state.observedPower) : state.sandbox ? t('status.ready') : t('managedMachines.creation.resourceReady') },
        ['checkNow'],
      );
    case 'stopRefused':
      return { ...present('warning', { cause: state.cause }, ['checkNow', 'openProvider']), word: t('managedMachines.creation.stillOn') };
    case 'observationUnavailable':
      return present(
        'warning',
        {
          cause: t('managedMachines.creation.observationUnavailableCause'),
          detail: t('managedMachines.creation.observationUnavailableDetail'),
        },
        ['checkNow'],
      );
    case 'creationCanceledCleanup':
      // Billing is uncertain until cleanup is confirmed: it is the page's one banner, titled with the state, whose body
      // says what happened and what it means for the bill once (TH D-J). A local machine bills no one.
      return { ...present(
        'warning',
        { cause: t('managedMachines.creation.canceledCleanup'),
          ...(state.cost?.kind === 'local' ? {} : { detail: t('managedMachines.creation.mayBill') }) },
        // Check now confirms the cleanup; Delete… ends the resource and is the destructive way, last (TH MB-3).
        ['review', 'checkNow', 'openProvider', 'remove', 'deleteNow'],
        { title: t('managedMachines.creation.cleanupPendingShort') },
      ), word: t('managedMachines.creation.cleanupPendingShort') };
    case 'stopPending':
      return present('pending', { detail: t('managedPower.stopPending') }, [
        'checkNow',
      ]);
    case 'powerPending':
      return present(
        'pending',
        {
          detail: t('managedMachines.power.pending', {
            name: state.name,
            state: state.state,
          }),
        },
        ['checkNow'],
      );
    case 'stoppedStorage': {
      const startable = canStartAsleepManagedMachine(state.wake);
      // Without hours the line itself says why nothing starts it; an earlier refusal would only repeat it.
      const refusal = startable ? state.refusal : undefined;
      return { ...present(
        refusal ? 'warning' : 'neutral',
        { cause: refusal, detail: [state.startWaiting ? t('managedPower.asleepStartWaiting')
          // After a refused Start the state's word and the reason say it; what usually starts it would contradict them.
          : refusal ? undefined : describeAsleepLine(state.wake),
          state.diskDeletionAt === undefined ? undefined : t('managedPower.stoppedDiskDeadline', {
            date: formatCalendarDate(state.diskDeletionAt, getPreferredLanguage()),
          }),
          // The page's notice that its hours are gone carries the date.
          state.deleteAt === undefined || state.wake?.kind === 'hoursGone' ? undefined
            : t('cloudComputers.filesDeletedOn', { date: formatAsOfTime(state.deleteAt) }),
        ].filter(Boolean).join(' · ') },
        state.startWaiting ? ['review'] : startable ? ['start'] : [],
      ), word: t('managedPower.asleep') };
    }
    case 'storageUnknown':
      return present('warning', { cause: t('managedPower.storageUnknown') }, [
        'checkNow',
      ]);
    case 'creationCanceled':
      return state.refusal
        ? { ...present('warning', { cause: state.refusal }, ['remove']), word: t('inbox.actionOperations.status.failed') }
        : { ...present('neutral', { detail: t('managedMachines.creation.canceledBeforeCreate') }, [
          'remove',
        ]), word: t('managedMachines.creation.canceledShort') };
    case 'notCreated':
      return { ...present(state.refusal ? 'warning' : 'neutral', { cause: state.refusal, detail: t('managedMachines.inspect.notCreated') }, ['remove']),
        word: t('managedMachines.inspect.notCreated') };
    // An ended resource can't come back; creating another is its own step through the configurator.
    case 'absent':
      return { ...present('neutral', { detail: state.deletedAt === undefined ? t('managedPower.resourceAbsent')
        : t('files.pane.page.deletedAt', { time: formatAsOfTime(state.deletedAt) }) },
      // Archive keeps a cloud computer signed in, so until its Delete that is the one action that ends it, last.
      state.deletable ? ['createAnother', 'deleteNow'] : ['remove', 'createAnother']), word: t('managedPower.ended') };
    case 'notFound':
      return { ...present('warning', { cause: t('managedMachines.creation.absentUnderCurrentKey', { provider: state.provider, then: 'delete' }) },
        ['checkNow', 'remove', 'openProvider']), word: t('managedMachines.creation.notFoundShort') };
    case 'expired':
      return { ...present('neutral', { detail: t('managedPower.expired') }, [
        'remove', 'createAnother',
      ]), word: t('managedPower.ended') };
    case 'volumeLost':
      return present('warning', { cause: t('managedPower.volumeLost') }, [
        'remove',
      ]);
    case 'configuredLimits':
      return present('neutral', {
        detail: t('managedRetention.configuredLimits', {
          provider: state.provider,
          lifetime: formatRetentionDuration(state.lifetimeMs),
          idle: state.idleMs === undefined ? undefined : formatRetentionDuration(state.idleMs),
        }),
      }, []);
    case 'nativeExpiry':
      return present(
        'neutral',
        {
          detail: t('managedRetention.nativeExpiry', {
            provider: state.provider,
            time: formatAsOfTime(state.at),
          }),
        },
        [],
      );
    case 'unsupported':
      return present(
        'neutral',
        {
          detail: t('managedPower.unsupported', {
            provider: state.provider,
            effect: state.effect,
          }),
        },
        [],
      );
    case 'busy':
      return present('neutral', { detail: t('managedRetention.busy') }, []);
    case 'activityUnknown':
      return present(
        'warning',
        { cause: t('managedRetention.activityUnknown') },
        ['checkNow'],
      );
    case 'draining':
      return present('pending', { detail: t('managedRetention.draining') }, []);
    case 'cleanupPending':
      return { ...present(
        'danger',
        {
          // The banner's title names the state; its body says what it means for the bill.
          detail: [t('managedMachines.cleanup.mayStillExist'), state.cost?.kind === 'local' ? undefined : t('managedCleanup.pendingDetail'), state.reason]
            .filter(Boolean)
            .join(' '),
        },
        ['review', 'tryAgain', 'openProvider'],
        { title: state.failedName === undefined ? t('managedCleanup.pendingTitle')
          : t('managedMachines.creation.removalFailedTitle', { name: state.failedName }) },
      ), word: t('managedMachines.creation.cleanupPendingShort') };
    case 'deleting':
      return present('pending', { cause: state.refusal, detail: t(state.notStarted === 'manager' ? 'managedMachines.cleanup.notStartedDetail'
        : state.notStarted === 'person' ? 'managedMachines.cleanup.notStartedPressAgain' : 'managedMachines.cleanup.running') }, ['checkNow', 'remove', 'openProvider']);
    case 'cleanupUnknown':
      return { ...present(
        'warning',
        state.keyUnavailable ? { cause: state.keyUnavailable } : state.keyMayHaveChanged ? { cause: t('managedMachines.creation.absentUnderCurrentKey', { then: 'archive' }) } : {
          cause: t('managedMachines.cleanup.unknownCause'),
          detail: t('managedMachines.cleanup.unknownDetail'),
        },
        ['checkNow', 'remove', 'openProvider'],
      ), word: t('managedMachines.creation.cleanupUnknownShort') };
    case 'cleanupManual':
      return { ...present(
        'warning',
        {
          cause: t('managedMachines.cleanup.manualCause'),
          detail: state.provider ? t('managedMachines.cleanup.manualDetail', { provider: state.provider }) : t('managedCleanup.consoleHelp'),
        },
        ['openProvider', 'remove'],
      ), word: t('managedMachines.creation.cleanupUnknownShort') };
    case 'providerRemoved':
      return present(
        'warning',
        {
          cause: t('managedMachines.provider.removed', {
            provider: state.provider,
          }),
        },
        ['reinstall'],
      );
    case 'providerUnreachable':
      return present(
        'warning',
        {
          cause: t('managedMachines.provider.unreachableCause', {
            provider: state.provider,
          }),
          detail: t('managedMachines.provider.lastChecked', {
            time: formatAsOfTime(state.checkedAt),
          }),
        },
        ['checkNow'],
      );
    case 'credentialRefused':
      return present(
        'warning',
        { cause: t('managedMachines.credential.refused') },
        ['reconnect'],
      );
    case 'localMissing':
      return present(
        'warning',
        {
          cause: t('managedMachines.local.missingCause', {
            controller: state.controller,
          }),
          detail: t('managedMachines.local.missingDetail'),
        },
        ['checkNow'],
      );
    case 'controllerRequired':
      return present(
        'neutral',
        {
          detail: t('managedMachines.controller.required', {
            controller: state.controller,
          }),
        },
        [],
      );
    case 'stoppedCharges':
      return present(
        'neutral',
        {
          detail: t('managedMachines.billing.stopped', {
            charges: state.charges,
          }),
        },
        [],
      );
    case 'resumeUnsupported':
      return present(
        'neutral',
        { detail: t('managedMachines.resume.unsupported') },
        ['createAnother'],
      );
    case 'mayExist':
      return { ...present(
        'warning',
        {
          cause: t('managedMachines.creation.unknownCause', {
            name: state.name,
          }),
          detail: t('managedMachines.creation.unknownDetail'),
        },
        ['checkNow', 'openProvider'],
      ), word: t('managedMachines.creation.mayExistShort') };
  }
}

export function managedLifecycleActionLabel(
  action: ManagedLifecycleAction,
  provider?: string,
): string {
  switch (action) {
    case 'review':
      return t('managedMachines.actions.review');
    case 'start':
      return t('managedMachines.actions.start');
    case 'checkNow':
      return t('managedMachines.inspect.checkNow');
    case 'tryAgain':
      return t('managedMachines.actions.tryAgain');
    case 'openProvider':
      return provider
        ? t('managedMachines.actions.openProvider', { provider })
        : t('managedMachines.actions.openConsole');
    case 'reinstall':
      return t('managedMachines.actions.reinstall');
    case 'remove':
      return t('managedMachines.actions.remove');
    case 'reconnect':
      return t('managedMachines.actions.reconnect');
    case 'createAnother':
      return t('managedMachines.actions.createAnother');
    case 'deleteNow':
      return t('managedMachines.actions.delete');
    case 'cancel':
      return t('common.cancel');
    case 'change':
      return t('managedMachines.actions.change');
  }
}

/** One word for the state everywhere ("Asleep", as the header and rail say it), then what starts it again. */
function describeAsleepLine(wake: ManagedAsleepWake | undefined): string {
  switch (wake?.kind) {
    case 'onSend': return t('managedPower.asleepWakesOnSend');
    case 'waitsForController': return wake.controller === null ? t('managedPower.asleepWaitsForControllerUnnamed')
      : t('managedPower.asleepWaitsForController', { controller: wake.controller });
    case 'hoursUsedUp': return [t('managedPower.asleep'), t('cloudComputers.noneUntil', { date: formatCloudComputerHoursReset(Date.now()) })].join(' · ');
    case 'hoursGone':
    case 'off': return t('managedPower.asleepNoWake');
    case undefined: return t('managedPower.asleep');
  }
}

/**
 * Asleep is a state, not a failure (UI refinements 2026-11-24). What a destination row says after its power word
 * ("Asleep · …"): that Send starts it, or else what does, from the same wake rule the asleep line above reads.
 */
export function describeAsleepDestinationClause(input: Readonly<{
  startsOnSend: boolean;
  runtime: ManagedMachineInputRuntimeV1 | null | undefined;
  /** Someone else's Machine: its owner starts it, not this person. */
  shared: boolean;
}>): string {
  if (input.startsOnSend) return t('managedWake.startsOnSend');
  const wake = input.runtime;
  if (wake?.asleepWake === 'waitsForController'
    || (wake?.newSessionWake?.kind === 'unavailable' && wake.newSessionWake.reason === 'controller_unavailable')) {
    return t('managedPower.startsWhenManagerOnline');
  }
  return input.shared ? t('managedPower.ownerStartsIt') : t('managedPower.startFromMachine');
}

/** The freshness of what an asleep Machine last reported: said once, with no retry, since nothing answers until it wakes. */
export function describeAsleepAsOf(at: number): string {
  return t('managedPower.asleepAsOf', { time: formatAsOfTime(at) });
}
