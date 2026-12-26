import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ManagedMachineV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import type { ActionOperationSnapshotV1 } from '@happier-dev/protocol/actions/operations/v1';
import { standardCleanup } from '@/dev/testkit';
import { installSettingsViewCommonModuleMocks } from '@/components/settings/settingsViewTestHelpers';
import { createManagedMachineSelectionDraft } from '@/sync/domains/state/newSessionManagedMachineDraft';
import { t } from '@/text';

import type { NewSessionManagedMachineDraftModel } from '../newSessionScreenModelTypes';
import { presentNewSessionManagedRun } from './newSessionManagedRun';

installSettingsViewCommonModuleMocks({
  text: async () => vi.importActual<typeof import('@/text')>('@/text'),
});
afterEach(() => standardCleanup());

const accountReceipt = {
  launch: {
    provider: { pluginId: 'machine.vercel', localId: 'sandbox' },
    schemaVersion: 1,
    name: 'vercel-1',
    choices: {},
  },
  optionStatus: 'current' as const,
  prerequisites: [],
  billing: {
    location: 'cloud' as const,
    stoppedBilling: 'not-billed' as const,
  },
  retentionCapabilities: {
    supportedIntents: ['stop' as const, 'delete' as const],
  },
  retention: { kind: 'until-delete' as const },
  wakeOnAcceptedMessage: false,
};
const CONTROLLER = { machineId: 'controller', installationId: 'installation' };
const selectionFor = (controller?: typeof CONTROLLER) =>
  createManagedMachineSelectionDraft({
    selection: { kind: 'preset', homeId: 'home', id: 'preset', revision: 1 },
    receipt: { ...accountReceipt, ...(controller ? { controller } : {}) },
  });
const row: ManagedMachineV1 = {
  id: 'managed-1',
  homeId: 'home',
  custodianAccountId: 'account',
  launch: accountReceipt.launch,
  allocation: 'bound',
  creationState: 'active',
  desired: 'start',
  desiredWhen: 'now',
  intentRevision: 1,
  retention: { kind: 'until-delete' },
  wakeOnAcceptedMessage: false,
  resource: {
    contributionRef: { pluginId: 'machine.vercel', localId: 'sandbox' },
    schemaVersion: 1,
    value: { id: 'sbx_1' },
  },
};

function draft(
  overrides: Partial<NewSessionManagedMachineDraftModel>,
): NewSessionManagedMachineDraftModel {
  return {
    selection: selectionFor(CONTROLLER),
    acquisition: null,
    select: () => {},
    retryInstallation: () => {},
    progress: { kind: 'idle' },
    ...overrides,
  };
}
const stepStates = (run: ReturnType<typeof presentNewSessionManagedRun>) =>
  run?.kind === 'run' ? run.steps.map((step) => [step.id, step.state]) : null;

describe('a one-off creation above the composer (owner ruling 2026-12-05)', () => {
  it.each(['home_not_guest_reachable', 'native_install_failed'] as const)(
    'says a failed creation through the shared failure owner, never its raw diagnostic (%s)',
    (errorCode) => {
      const raw =
        errorCode === 'native_install_failed'
          ? 'installer diagnostic with commands'
          : 'home_not_guest_reachable';
      const operation: ActionOperationSnapshotV1 = {
        version: 1,
        operationId: 'creation',
        revision: 1,
        actionId: 'machines.managed.acquire',
        state: 'failed',
        scope: { accountId: 'owner', machineId: 'controller' },
        title: 'Create Guest',
        createdAt: 1,
        cancellation: 'unsupported',
        error: { errorCode, error: raw },
      };
      const run = presentNewSessionManagedRun(
        draft({ progress: { kind: 'failed', code: errorCode, operation } }),
      );
      expect(run?.kind === 'run' && run.failure?.cause).toContain(
        t(
          errorCode === 'native_install_failed'
            ? 'approvals.failureUnworded'
            : 'managedMachines.creation.homeNotGuestReachable',
        ),
      );
      if (errorCode === 'native_install_failed') expect(run?.kind === 'run' && run.failure?.cause).not.toContain(raw);
    },
  );

  it.each([
    ['preset_limit_reached', 'machinePresets.limitWaits', {}],
    ['some_unknown_code', 'approvals.failureUnworded', {}],
    ['full_access_required', 'managedMachines.creation.fullAccessRequired', {}],
    ['full_access_required', 'managedMachines.creation.fullAccessAfterCreation', { startsWithoutAccountKey: true }],
  ] as const)(
    'says what stopped an acquire refused before any operation exists (%s)',
    (code, expected, facts) => {
      const run = presentNewSessionManagedRun(
        draft({ progress: { kind: 'failed', code, ...facts } }),
      );
      expect(run?.kind === 'run' && run.failure?.cause).toContain(t(expected));
      expect(stepStates(run)?.[0]).toEqual(['create', 'failed']);
    },
  );

  it('asks to keep this device open only while it does the work itself', () => {
    const here = presentNewSessionManagedRun(
      draft({ selection: selectionFor(), progress: { kind: 'acquiring' } }),
    );
    expect(here?.kind === 'run' && here.note?.text).toBe(
      t('managedMachines.creation.keepOpen', { name: 'vercel-1' }),
    );
    expect(stepStates(here)).toEqual([
      ['create', 'running'],
      ['install', 'pending'],
      ['setup', 'pending'],
      ['ready', 'pending'],
    ]);
    // The row says the sandbox is bound and installed while this device still joins it: Install is current.
    const joining = presentNewSessionManagedRun(
      draft({
        selection: selectionFor(),
        progress: { kind: 'acquiring', managedId: row.id },
        retainedMachine: {
          machine: { ...row, bootstrapInstalled: true },
        },
      }),
    );
    expect(stepStates(joining)?.slice(0, 2)).toEqual([
      ['create', 'succeeded'],
      ['install', 'running'],
    ]);
    // A controller does the work, or the guest joins on its own: nothing holds this device.
    expect(
      presentNewSessionManagedRun(draft({ progress: { kind: 'acquiring' } })),
    ).not.toHaveProperty('note');
    const enrolling = presentNewSessionManagedRun(
      draft({
        selection: selectionFor(),
        progress: { kind: 'enrollment_pending', managedId: row.id },
      }),
    );
    expect(enrolling).not.toHaveProperty('note');
    expect(stepStates(enrolling)?.slice(0, 2)).toEqual([
      ['create', 'succeeded'],
      ['install', 'running'],
    ]);
    // Once it joined, the computer sets itself up and installs the Agent.
    expect(stepStates(presentNewSessionManagedRun(draft({ selection: selectionFor(),
      progress: { kind: 'enrollment_pending', managedId: row.id, joined: true } })))?.slice(1, 3)).toEqual([
      ['install', 'succeeded'],
      ['setup', 'running'],
    ]);
  });

  it('says that the original is sent and the edits stay a draft, while it runs and beside its Retry', () => {
    for (const progress of [
      { kind: 'acquiring', keepsEdits: true },
      { kind: 'failed', code: 'outcome_unknown', keepsEdits: true },
    ] as const) {
      const run = presentNewSessionManagedRun(draft({ progress }));
      expect(run?.kind === 'run' && run.note?.text).toBe(t('managedMachines.creation.sendsOriginal'));
      const unedited = presentNewSessionManagedRun(draft({ progress: { ...progress, keepsEdits: undefined } }));
      expect(unedited).not.toHaveProperty('note');
    }
  });

  it('reads a retained, bound, unjoined machine as Setup interrupted with the same-resource Retry', () => {
    const retryInstallation = vi.fn();
    const base = draft({
      selection: selectionFor(),
      retryInstallation,
      cancel: vi.fn(),
    });
    const run = presentNewSessionManagedRun({
      ...base,
      retainedMachine: { machine: row },
    });
    expect(run).toMatchObject({
      kind: 'run',
      title: t('managedMachines.creation.interruptedTitle'),
      activeStepStartedAtMs: null,
    });
    expect(run?.kind === 'run' && run.failure?.cause).toContain(t('managedMachines.creation.interruptedMayBill'));
    // Nothing is running: no spinner stage, and the install it cannot confirm is not drawn done.
    expect(stepStates(run)?.some(([, state]) => state === 'running')).toBe(
      false,
    );
    expect(stepStates(run)?.[1]).toEqual(['install', 'pending']);
    if (run?.kind === 'run') run.onRetry?.();
    expect(retryInstallation).toHaveBeenCalledOnce();
    // Joined, or never bound: not interrupted, so nothing stands above the composer.
    expect(
      presentNewSessionManagedRun({
        ...base,
        retainedMachine: {
          machine: { ...row, enrolledMachineId: 'guest-1' },
        },
      }),
    ).toBeNull();
    expect(
      presentNewSessionManagedRun({
        ...base,
        retainedMachine: {
          machine: { ...row, allocation: 'may-exist', resource: undefined },
        },
      }),
    ).toBeNull();
  });

  it('says that the computer still exists and may bill when the start failed after it was made', () => {
    const failedWith = (progress: Extract<NewSessionManagedMachineDraftModel['progress'], { kind: 'failed' }>, machine?: ManagedMachineV1) => {
      const run = presentNewSessionManagedRun(draft({ progress, ...(machine ? { retainedMachine: { machine } } : {}) }));
      return run?.kind === 'run' ? run : null;
    };
    const progress = { kind: 'failed', code: 'installation_failed', managedId: row.id, retryInstallationAvailable: true } as const;
    const mayBill = t('managedMachines.creation.interruptedMayBill');
    expect(failedWith(progress, row)?.failure?.cause).toContain(mayBill);
    // Nothing was made, or nobody knows of a computer: no such claim.
    expect(failedWith(progress, { ...row, allocation: 'unsubmitted', resource: undefined })?.failure?.cause).not.toContain(mayBill);
    expect(failedWith({ kind: 'failed', code: 'home_not_guest_reachable' })?.failure?.cause).not.toContain(mayBill);
    const unread = failedWith({ kind: 'failed', code: 'machine_access_not_supported', managedId: row.id, stateUnread: true }, row);
    expect(unread?.title).toBe(t('managedMachines.creation.unreadTitle', { name: 'vercel-1' }));
    expect(unread?.failure).toEqual({ cause: t('managedMachines.creation.unreadCause'), details: 'machine_access_not_supported' });
    expect(stepStates(unread)?.some(([, state]) => state === 'failed' || state === 'running')).toBe(false);
  });

  it.each([
    { left: 'a failed start', progress: { kind: 'failed', code: 'spawn_failed', managedId: row.id } },
    { left: 'a closed app', progress: { kind: 'idle' } },
  ] as const)('says that a computer of your own still exists after $left, without a word on cost', ({ progress }) => {
    const base = selectionFor(CONTROLLER);
    const selection = { ...base, receipt: { ...accountReceipt, controller: CONTROLLER, billing: { location: 'local' as const, stoppedBilling: 'not-billed' as const } } };
    const run = presentNewSessionManagedRun({ ...draft({ progress }), selection, retainedMachine: { machine: row } });
    const cause = run?.kind === 'run' ? run.failure?.cause : undefined;
    expect(cause).toContain(t('managedMachines.creation.stoppedCause'));
    expect(cause).not.toContain(t('managedMachines.creation.interruptedMayBill'));
  });

  it('offers Continue without setup only when an optional setup stage failed on a usable machine', () => {
    const continueWithoutSetup = vi.fn();
    const retrySetup = vi.fn();
    const setupFailed = presentNewSessionManagedRun(
      draft({
        continueWithoutSetup,
        retrySetup,
        progress: {
          kind: 'failed',
          code: 'setup_failed',
          managedId: row.id,
          retrySetupAvailable: true,
          continueWithoutSetupAvailable: true,
        },
      }),
    );
    if (setupFailed?.kind !== 'run') throw new Error('Expected the run surface');
    setupFailed.onContinueWithoutSetup?.();
    expect(continueWithoutSetup).toHaveBeenCalledOnce();
    setupFailed.onRetry?.();
    expect(retrySetup).toHaveBeenCalledOnce();
    // Bootstrap (installation) and reachability failures leave no usable machine: never offered.
    for (const progress of [
      { kind: 'failed', code: 'installation_failed', managedId: row.id, retryInstallationAvailable: true },
      { kind: 'failed', code: 'home_not_guest_reachable' },
    ] as const) {
      const run = presentNewSessionManagedRun(draft({ continueWithoutSetup, progress }));
      expect(run?.kind === 'run' && run.failure).toBeTruthy();
      expect(run).not.toHaveProperty('onContinueWithoutSetup');
    }
  });

  it('offers one Cancel for a running, failed or interrupted creation, and says when it is stopping', () => {
    const cancel = vi.fn();
    const runs = [
      draft({ cancel, progress: { kind: 'failed', code: 'installation_failed', managedId: row.id } }),
      draft({ selection: selectionFor(), cancel, retainedMachine: { machine: row } }),
      draft({ cancel, progress: { kind: 'acquiring' } }),
    ].map(presentNewSessionManagedRun);
    for (const run of runs) {
      if (run?.kind !== 'run') throw new Error('Expected the run surface');
      expect(run.busy).toBe(false);
      run.onCancel?.();
    }
    expect(cancel).toHaveBeenCalledTimes(3);
    // Nothing is asked about a computer that never joined, so nothing is announced.
    expect(presentNewSessionManagedRun(draft({ cancel, progress: { kind: 'acquiring', stopping: true } }))).not.toHaveProperty('note');
    const stopping = presentNewSessionManagedRun(draft({ cancel, progress: { kind: 'acquiring', stopping: true },
      retainedMachine: { machine: { ...row, enrolledMachineId: 'guest' } } }));
    // The title stays short enough for a phone; what happens next stands below it.
    expect(stopping).toMatchObject({ busy: true, title: t('runs.stop.stoppingLabel'), note: { text: t('managedMachines.creation.stopping') } });
  });

  it('says on the button that Cancel deletes a computer that never joined', () => {
    const label = (overrides: Partial<NewSessionManagedMachineDraftModel>) => {
      const run = presentNewSessionManagedRun(draft({ cancel: vi.fn(), ...overrides }));
      if (run?.kind !== 'run') throw new Error('Expected the run surface');
      return run.cancelLabel;
    };
    const joined = { machine: { ...row, enrolledMachineId: 'guest' } };
    const both = t('managedMachines.creation.cancelAndDelete');
    expect(label({ progress: { kind: 'acquiring' } })).toBe(both);
    expect(label({ progress: { kind: 'enrollment_pending', managedId: row.id }, retainedMachine: { machine: row } })).toBe(both);
    // One that joined is asked about first, and before the approval nothing is made.
    expect(label({ progress: { kind: 'enrollment_pending', managedId: row.id, joined: true } })).toBeUndefined();
    expect(label({ progress: { kind: 'acquiring' }, retainedMachine: joined })).toBeUndefined();
    expect(label({ progress: { kind: 'approval' } })).toBeUndefined();
    // Nothing runs anymore: what is left is deleted.
    expect(label({ progress: { kind: 'failed', code: 'installation_failed', managedId: row.id } })).toBe(t('common.delete'));
    expect(label({ selection: selectionFor(), retainedMachine: { machine: row } })).toBe(t('common.delete'));
    expect(label({ progress: { kind: 'failed', code: 'home_not_guest_reachable' } })).toBeUndefined();
  });

  it('shows no card for a computer the person already deleted', () => {
    const deleted = { machine: { ...row, desired: 'delete' as const } };
    const operation = { version: 1, operationId: 'creation', revision: 2, actionId: 'machines.managed.acquire', state: 'cancelled',
      scope: { accountId: 'owner', machineId: 'controller' }, title: 'Create Guest', createdAt: 1, cancellation: 'supported' } as const;
    for (const progress of [{ kind: 'idle' }, { kind: 'failed', code: 'creation_canceled', managedId: row.id, operation }] as const)
      expect(presentNewSessionManagedRun(draft({ cancel: vi.fn(), retryCreation: 'send', progress, retainedMachine: deleted }))).toBeNull();
  });

  it('keeps the card of a Delete that failed: it names what failed and Retry deletes again', () => {
    const cancel = vi.fn();
    const run = presentNewSessionManagedRun(draft({ cancel, retryCreation: 'send',
      progress: { kind: 'failed', code: 'native_intent_unconfirmed', managedId: row.id, removalFailed: true },
      retainedMachine: { machine: { ...row, enrolledMachineId: 'guest', desired: 'delete' } } }));
    if (run?.kind !== 'run' || !run.failure) throw new Error('Expected a failed run');
    expect(run.title).toBe(t('managedMachines.creation.removalFailedTitle', { name: 'vercel-1' }));
    // Nothing says that the start itself failed, and Send would start on a computer that is going away.
    expect(stepStates(run)?.some(([, state]) => state === 'failed')).toBe(false);
    expect(run).not.toHaveProperty('retrySends');
    run.onRetry?.();
    expect(cancel).toHaveBeenCalledOnce();
    expect(run.onCancel).toBeUndefined();
  });

  it.each(['cancelled', 'failed'] as const)('still says that it is stopping once its work ended as %s, until the person answered', (state) => {
    const operation: ActionOperationSnapshotV1 = { version: 1, operationId: 'creation', revision: 2, actionId: 'machines.managed.acquire', state,
      scope: { accountId: 'owner', machineId: 'controller' }, title: 'Create Guest', createdAt: 1, cancellation: 'supported',
      ...(state === 'failed' ? { error: { errorCode: 'installation_failed', error: 'installation_failed' } } : {}) };
    const run = presentNewSessionManagedRun(draft({ changeMachine: vi.fn(), retryCreation: 'send', cancel: vi.fn(),
      progress: { kind: 'acquiring', stopping: true, managedId: row.id, operation } }));
    expect(run).toMatchObject({ kind: 'run', busy: true, failure: null, title: t('runs.stop.stoppingLabel') });
    expect(run).not.toHaveProperty('retrySends');
    expect(run).not.toHaveProperty('onChooseAnother');
    expect(stepStates(run)?.map(([, step]) => step)).not.toContain('failed');
  });

  it('keeps the owner diagnostic behind the card\'s Technical details, not in the cause', () => {
    const run = presentNewSessionManagedRun(
      draft({
        progress: {
          kind: 'failed',
          code: 'action_failed',
          diagnosticDetail: 'credential_scope_denied · ManagedMachineControllerError',
        },
      }),
    );
    if (run?.kind !== 'run' || !run.failure) throw new Error('Expected a failed run');
    expect(run.failure.details).toBe('credential_scope_denied · ManagedMachineControllerError');
    expect(run.failure.cause).not.toContain('ManagedMachineControllerError');
    expect(run.failure.cause).not.toContain('action_failed');
  });

  it('offers no Retry when no hours are left, only another machine and Cancel; any other reason keeps it', () => {
    const changeMachine = () => {};
    const cancel = () => {};
    const show = (code: string, retryCreation: NewSessionManagedMachineDraftModel['retryCreation']) => {
      const run = presentNewSessionManagedRun(draft({ progress: { kind: 'failed', code }, retryCreation, changeMachine, cancel }));
      if (run?.kind !== 'run') throw new Error('Expected a failed run');
      return { retries: Boolean(run.onRetry || run.retrySends), other: run.onChooseAnother, cancel: run.onCancel };
    };
    for (const retry of [() => {}, 'send'] as const) {
      expect(show('insufficient_credits', retry)).toEqual({ retries: false, other: changeMachine, cancel });
      expect(show('spend_limit_reached', retry)).toEqual({ retries: true, other: changeMachine, cancel });
    }
  });

  it('says the cause once as a sentence; its code shows only under Technical details', () => {
    const operation: ActionOperationSnapshotV1 = {
      version: 1, operationId: 'creation', revision: 1, actionId: 'machines.managed.acquire', state: 'failed',
      scope: { accountId: 'owner', machineId: 'controller' }, title: 'Create machine', createdAt: 1,
      cancellation: 'unsupported', error: { errorCode: 'target_unavailable', error: 'target_unavailable' },
    };
    for (const progress of [
      { kind: 'failed', code: 'target_unavailable', operation },
      { kind: 'failed', code: 'preset_limit_reached' },
    ] as const) {
      const run = presentNewSessionManagedRun(draft({ progress }));
      if (run?.kind !== 'run' || !run.failure) throw new Error('Expected a failed run');
      expect(run.failure.cause).not.toContain(progress.code);
      expect(run.failure.details).toBe(progress.code);
    }
  });

  it('says a setup failure on the joined machine as setup, never as a machine or Session that could not start', () => {
    const run = presentNewSessionManagedRun(
      draft({
        progress: {
          kind: 'failed',
          code: 'setup_failed',
          managedId: row.id,
          machineSetup: { setup: { scripts: [{ body: 'pnpm install' }] }, state: 'failed', errorCode: 'setup_failed' },
          retrySetupAvailable: true,
          continueWithoutSetupAvailable: true,
        },
      }),
    );
    if (run?.kind !== 'run' || !run.failure) throw new Error('Expected a failed run');
    expect(run.title).toBe(t('managedMachines.creation.setupFailedTitle', { name: 'vercel-1' }));
    expect(run.failure.cause).toBe(t('managedMachines.creation.setupFailedCause'));
    expect(run.failure.details).toBe('setup_failed');
    expect(stepStates(run)).toEqual([
      ['create', 'succeeded'],
      ['install', 'succeeded'],
      ['setup', 'failed'],
      ['ready', 'pending'],
    ]);
  });

  it('collapses to the one-line ready line once every stage is done, before the Session opens', () => {
    const run = presentNewSessionManagedRun(
      draft({
        cancel: vi.fn(),
        progress: {
          kind: 'setup_pending',
          managedId: row.id,
          machineId: 'guest-1',
          state: 'running',
          machineSetup: { setup: { scripts: [{ body: 'pnpm install' }] }, state: 'succeeded' },
        },
      }),
    );
    expect(run).toEqual({ kind: 'ready', text: t('managedMachines.creation.ready', { name: 'vercel-1' }) });
  });

  it('leaves a sandbox Session start to its own surface', () => {
    expect(
      presentNewSessionManagedRun(
        draft({
          progress: {
            kind: 'session_starting',
            operationAddress: {
              serverId: 'home',
              machineId: 'controller',
              operationId: 'spawn',
            },
          },
        }),
      ),
    ).toBeNull();
  });
});
