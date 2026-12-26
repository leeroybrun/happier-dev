import { describe, expect, it } from 'vitest';
import { resolveMachineRecipeStepInputsV1, type MachineRecipeV1 } from '@happier-dev/protocol/machines/setup/machineRecipeV1';
import { evaluateInputPredicate } from '@happier-dev/protocol/inputs';
import { applyMachineSetupEffectPlan, checkMachineSetupEffectPlan, createMachineSetupNativeBackend,
    type MachineSetupNativeCommand } from '../../../machineSetup/index.js';
import { tailscaleMembershipPrograms } from './membership.js';
import { tailscaleRelayAccessProvider } from './index.js';

function machine(initialOnline = true, initialState = 'Running', initialWantRunning = true) {
    let state = initialState;
    let wantRunning = initialWantRunning;
    let online = initialOnline;
    let operator = 'daemon-user';
    const commands: MachineSetupNativeCommand[] = [];
    const nativeEffects: string[][] = [];
    const backend = createMachineSetupNativeBackend({ run: async command => {
        commands.push(command);
        if (command.args[0] === 'status') return { code: 0, stdout: JSON.stringify({ BackendState: state,
            ...(state === 'NeedsLogin' ? {} : { HaveNodeKey: true }), Self: { Online: online } }), stderr: '' };
        if (command.args[0] === 'debug') return { code: 0, stdout: JSON.stringify({ OperatorUser: operator, WantRunning: wantRunning }), stderr: '' };
        nativeEffects.push([...command.args]);
        if (command.args[0] === 'down') { wantRunning = false; if (state !== 'NeedsLogin') state = 'Stopped'; }
        else if (command.args[0] === 'logout') { state = 'NeedsLogin'; online = false; wantRunning = false; }
        else if (command.args[0] === 'up') { state = 'Running'; online = true; wantRunning = true; }
        else if (command.args[0] === 'set') operator = command.args[1]!.slice('--operator='.length);
        return { code: 0, stdout: '', stderr: '' };
    } });
    return { commands, nativeEffects, backend, state: () => state };
}

async function plan(backend: ReturnType<typeof createMachineSetupNativeBackend>, key: boolean) {
    const inputs = { membership: { profileId: 'existing-profile', flags: key ? ['switch-network'] : [] },
        ...(key ? { setupCredentialFile: '/run/happier-machine-credentials/install.setup-key' } : {}) };
    const declaration: MachineRecipeV1 = tailscaleMembershipPrograms.join;
    const steps = declaration.steps.filter(step =>
        (step.when ?? []).every(condition => 'input' in condition && evaluateInputPredicate(condition.input, inputs)))
        .map(step => resolveMachineRecipeStepInputsV1(step, inputs));
    return checkMachineSetupEffectPlan({ basis: { kind: 'setup', machineId: 'machine', desiredRevision: 1 }, steps, backend });
}

describe('reviewed builtin Tailscale membership through the native interpreter', () => {
    it.each([false, true])('authenticates a selected key from NeedsLogin with WantRunning=%s', async wantRunning => {
        const f = machine(false, 'NeedsLogin', wantRunning);
        const reviewed = await plan(f.backend, true);
        expect(await applyMachineSetupEffectPlan({ plan: reviewed, backend: f.backend })).toMatchObject({ status: 'applied' });
        expect(f.nativeEffects).toEqual([
            ...(wantRunning ? [['down']] : []),
            ['up', '--force-reauth', '--auth-key=file:/run/happier-machine-credentials/install.setup-key'],
        ]);
        expect(f.state()).toBe('Running');
    });

    it.each(['Running', 'Stopped', 'NeedsLogin'])('leaves the active profile from %s and requires a new login', async state => {
        const f = machine(state === 'Running', state, state !== 'Stopped');
        const reviewed = await checkMachineSetupEffectPlan({
            basis: { kind: 'setup', machineId: 'machine', desiredRevision: 1 },
            steps: tailscaleMembershipPrograms.leave.steps.map(step => resolveMachineRecipeStepInputsV1(step, {})), backend: f.backend,
        });
        expect(await applyMachineSetupEffectPlan({ plan: reviewed, backend: f.backend })).toMatchObject({ status: 'applied' });
        expect(f.nativeEffects).toEqual(state === 'NeedsLogin' ? [] : [['logout']]);
        expect(f.state()).toBe('NeedsLogin');
    });

    it('does not accept a Running but offline local node as a completed connection', async () => {
        const f = machine(false);
        const reviewed = await plan(f.backend, false);
        expect(reviewed.nativeFacts).toMatchObject([{ stepId: 'tailscale-resume', status: 'drifted' }]);
        expect(await applyMachineSetupEffectPlan({ plan: reviewed, backend: f.backend })).toMatchObject({ status: 'applied' });
        expect(f.nativeEffects).toEqual([['up']]);
    });
    it.each(['linux', 'darwin', 'win32'] as const)('reviews a Running profile with isolation off on %s', async platform => {
        const commands: string[][] = [];
        const prepared = await tailscaleRelayAccessProvider.inspect?.({ membershipIntent: 'join', agentIsolationEnabled: false, config: null, ctx: {
                env: { HAPPIER_TAILSCALE_BIN: '/fixture/tailscale' }, upstreamUrl: null, platform,
                runCommand: async request => {
                    commands.push([...request.args]);
                    return { command: request.command, args: request.args, exitCode: 0, stderr: '',
                        stdout: request.args[0] === 'status' ? '{"BackendState":"Running","HaveNodeKey":true}'
                            : request.args[0] === 'switch' ? '[{"id":"existing-profile","selected":true}]'
                            : 'drwxr-xr-x 2 0 0 60 /run/tailscale\nsrw-rw-rw- 1 0 0 0 /run/tailscale/tailscaled.sock\n' };
                },
            } });
        expect(prepared).toMatchObject({ kind: 'confirmed', facts: { membership: {
            profileId: 'existing-profile', flags: [],
        } } });
        expect(commands).toEqual([['status', '--json'], ['switch', '--list', '--json']]);
    });

    it.each(['needsAuth', 'stopped'] as const)('does not launch interactive up without a selected key and usable native login (%s)', async state => {
        const commands: string[][] = [];
        const result = await tailscaleRelayAccessProvider.inspect?.({ membershipIntent: 'join', agentIsolationEnabled: false, config: null,
            ctx: { env: { HAPPIER_TAILSCALE_BIN: '/fixture/tailscale' }, upstreamUrl: null, platform: 'linux',
                runCommand: async request => {
                    commands.push([...request.args]);
                    return { command: request.command, args: request.args, exitCode: 0,
                        stdout: request.args[0] === 'status'
                            ? JSON.stringify({ BackendState: state === 'needsAuth' ? 'NeedsLogin' : 'Stopped', HaveNodeKey: state !== 'needsAuth' })
                            : '[]', stderr: '' };
                } } });
        expect(result).toEqual({ kind: 'refused', code: state === 'needsAuth' ? 'needsAuth' : 'invalid_provider_output' });
        expect(commands).toEqual([['status', '--json'], ...(state === 'needsAuth' ? [] : [['switch', '--list', '--json']])]);
    });

    it('adopts the observed Running profile with no selected key and no native mutation', async () => {
        const f = machine();
        const reviewed = await plan(f.backend, false);
        expect(reviewed.basis).not.toHaveProperty('selection');
        expect(reviewed.steps.map(step => step.id)).toEqual(['tailscale-resume']);
        const result = await applyMachineSetupEffectPlan({ plan: reviewed, backend: f.backend });
        expect(result).toMatchObject({ status: 'applied', completedStepIds: [] });
        expect(f.nativeEffects).toEqual([]);
    });

    it('reauthenticates a selected new key exactly once even when the native profile ID does not change', async () => {
        const f = machine();
        const reviewed = await plan(f.backend, true);
        const result = await applyMachineSetupEffectPlan({ plan: reviewed, backend: f.backend });
        expect(reviewed.steps.map(step => step.id)).toEqual(['tailscale-switch', 'tailscale-join']);
        expect(reviewed.nativeFacts.map(fact => fact.status)).toEqual(['drifted', 'satisfied']);
        expect(reviewed.steps[0]?.review).toMatchObject({ title: { key: 'bundledPlugins.shared.switchTailscaleNetwork' } });
        expect(result).toMatchObject({ status: 'applied', completedStepIds: ['tailscale-switch', 'tailscale-join'] });
        expect(f.nativeEffects).toEqual([
            ['down'], ['up', '--force-reauth', '--auth-key=file:/run/happier-machine-credentials/install.setup-key'],
        ]);
        expect(f.state()).toBe('Running');
        expect(JSON.stringify(reviewed)).not.toContain('secret-key-value');
    });
});
