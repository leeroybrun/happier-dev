import { describe, expect, it, vi } from 'vitest';
import { mkdir, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { runAddedHostedSession } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { prepareRunnerDaemonPluginServices } from '@/agent/runtime/session/process/runnerDaemonPluginServices';
import { AgentRuntimeDaemonServiceResponseV1Schema } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';
import { RunnerDaemonPluginServiceOperationV1Schema, decodeRunnerDaemonPluginServiceWireValueV1 } from '@/agent/runtime/session/process/agentRuntimeDaemonPluginServicesProtocol';
import { createProviderRedactionLease } from '@/providers/spawn/redaction';
import { createManagedServicesOwner } from '@/plugins/runtime/invocation/services/managedServicesOwner';
import { createManagedServiceProcessSupervisorHost } from '@/plugins/runtime/invocation/services/managedProcessSupervisor';
import { createUnavailableManagedServices } from '@/plugins/runtime/invocation/services/managedServicesAdapter';
import { createUnavailablePluginServices } from '@/plugins/runtime/invocation/services/unavailable';
import { resolvePluginPathWithinRoots } from '@/plugins/runtime/invocation/services/filesystem';
import { createAgentSessionRunnerFactoryBinding } from '@/plugins/runtime/runner/agentSessionRunnerFactoryBinding';
import { authorizeResolvedAgentNativeExecLaunchForHost, createStablePluginExecService, spawnAuthorizedHostExecLaunchForHost,
    installPreauthorizedPluginExecSpawnForHost, issueAgentNativeLaunchQualifierForHost,
    type HostAgentNativeLaunchPreparation } from '@/plugins/runtime/invocation/services/exec';
import { readAgentLaunchFrame } from '@/daemon/agentIsolation/agentLaunchFrame';
import { createAgentIsolationSessionContext } from '@/daemon/agentIsolation/agentIsolationSessionContext';
import { isHostAgentIsolationPolicyUnread, type HostAgentIsolationLaunchSnapshot } from '@/daemon/agentIsolation/agentIsolationLaunchPolicy';
import { createMachineIsolationReadinessSignal } from '@/daemon/agentIsolation/sessionPreparation';
import { deriveAgentIsolationMemberIdentity } from '@/daemon/agentIsolation/provisioning';
import { createPublicAcpSession } from '@/agent/acp/runtime/publicSession/createPublicAcpSession';
import { writeAcpTestAgentScript } from '@/agent/acp/testkit/subprocessHarness';
import { withTempDir } from '@/testkit/fs/tempDir';
import { createExecutionRunNativeOperationOwner } from './executionRunNativeOperation';
import { createRunnerDaemonPluginServicesHost } from './runnerDaemonPluginServicesHost';
import { createRunSetupQuestion } from '@/agent/runtime/bridges/executionRun/executionRunProjectSetup';
import { PluginError, isPluginError } from '@happier-dev/cli-common/plugins/errors';

import { buildPiRpcLaunch } from '../../../../../packages/plugins/pi/src/agent/runtime/rpc/args';
import { OPENCODE_PROVIDER_OWNED_ENV_KEYS } from '../../../../../packages/plugins/opencode/src/agent/providerBinding/adapter';
import { buildOpenCodeManagedServerSpawnSpec } from '../../../../../packages/plugins/opencode/src/agent/runtime/server/spawnSpec';

const executable = Object.freeze({ kind: 'systemTool', id: 'fixture-node' } as const);

// Replace only RunAs at the OS boundary. The real child reports its physical
// cwd and received frame; this does not simulate cross-UID filesystem access.
vi.mock('node:child_process', async importOriginal => {
    const actual = await importOriginal<typeof import('node:child_process')>();
    // The member's cwd is resolved through the same RunAs command before the launch.
    return { ...actual, execFile: (...args: unknown[]) => Reflect.apply(actual.execFile, undefined,
        args[0] !== 'sudo' || !Array.isArray(args[1]) || !args[1].includes('/fixture/happier-private-cwd') ? args
            : [process.execPath, ['-e', `
                const input = [];
                process.stdin.on('data', chunk => input.push(chunk));
                process.stdin.on('end', () => {
                    const { cwd, workspaceRoots } = JSON.parse(Buffer.concat(input).subarray(12));
                    process.stdout.write(JSON.stringify({ status: 'resolved', cwd, workspaceRoots }));
                });
            `], ...args.slice(2)]),
    spawn: (...args: Parameters<typeof actual.spawn>) => {
        if (args[0] !== 'sudo' || !args[1]?.includes('/fixture/happier-private-cwd')) return actual.spawn(...args);
        return actual.spawn(process.execPath, ['-e', `
            const input = [];
            process.stdin.on('data', chunk => input.push(chunk));
            process.stdin.on('end', () => process.stdout.write(JSON.stringify({
                cwd: process.cwd(), frame: Buffer.concat(input).toString('base64'),
            })));
        `], args[2]);
    } };
});

describe('runner native launch authority', () => {
    it.each(['policy becomes readable', 'registration closes'] as const)(
        'settles a guest managed Agent admission when %s', async outcome => {
            let snapshot: HostAgentIsolationLaunchSnapshot = { enabled: true, workspaceRoots: [],
                status: { kind: 'unavailable', code: 'metadata_unavailable' } };
            const read = () => snapshot;
            const readiness = createMachineIsolationReadinessSignal({ read, isUnread: isHostAgentIsolationPolicyUnread });
            let enterWait!: () => void;
            const waiting = new Promise<void>(resolve => { enterWait = resolve; });
            const agentIsolation = createAgentIsolationSessionContext({
                machine: { read, awaitReadable() {
                    const pending = readiness.awaitReadable();
                    enterWait();
                    return pending;
                } },
                managedHappierBinaryPath: undefined,
                requesterIdentity: { kind: 'isolated', separationRequired: true,
                    requester: { serverId: 'home', accountId: 'guest', machineId: 'machine', installationId: 'installation' } },
                readMaterial: () => undefined,
            });
            const services = createUnavailablePluginServices();
            const host = createRunnerDaemonPluginServicesHost({ createInvocation: async () => ({
                services, agentIsolation, resourceDescriptors: {},
                subscriptionCapabilities: { settingsWatch: false, eventSubscriptions: [], resourceWatches: [], notificationPreferencesWatch: false },
                dispose() {}, authorizeOperation: () => true, executeCurrentGlobalAction: async () => null,
                currentGlobalMcp: services.mcp, currentGlobalExternalSessions: services.sessions.external,
            }) });
            const invocationId = 'guest-run';
            const authority = {
                sessionId: 'guest-session',
                runner: { pid: 123, processStartTimeMs: 1, processCommandHash: '4'.repeat(64), snapshotIdentity: 'snapshot-1' },
                retainedAgent: createAgentSessionRunnerFactoryBinding({
                    v: 1, pluginId: 'fixture.plugin', pluginVersion: '1.0.0', agentId: 'fixture.agent', localAgentId: 'agent',
                    sourceCustody: { kind: 'managed', immutableGenerationId: 'generation-1', installSource: 'localPath' },
                    locator: { module: './agent.js', export: 'createRuntime', runtimeApiVersion: 1 },
                    normalizedModulePath: '/plugins/fixture/agent.js', loadMode: 'immutable-js',
                }),
            };
            try {
                await host.dispatch({ ...authority, operation: { kind: 'plugin_services.prepare_v1', requestId: 'prepare', invocationId } });
                const admission = host.dispatch({ ...authority, operation: { kind: 'plugin_exec.resolved_agent_launch.authorize_v1',
                    requestId: 'admit', invocationId, phase: 'admit', agentLaunchKind: 'managedService' } });
                // A premature refusal must fail the test instead of leaving it waiting for the Machine.
                const early = admission.then(() => 'admitted', error => error);
                expect(await Promise.race([early, waiting.then(() => 'waiting for policy')])).toBe('waiting for policy');
                if (outcome === 'registration closes') {
                    readiness.close();
                    await expect(admission).rejects.toMatchObject({ code: 'agent_isolation_unavailable',
                        details: { reason: 'metadata_unavailable' } });
                } else {
                    snapshot = { enabled: false, workspaceRoots: [], status: { kind: 'disabled' } };
                    readiness.notifyChanged();
                    await expect(admission).resolves.toMatchObject({ kind: 'plugin_services.result_v1', requestId: 'admit' });
                }
            } finally {
                readiness.close();
                await host.dispose();
            }
        },
    );

    it.skipIf(process.platform !== 'linux').each(['ordinary', 'custom ACP', 'OpenCode managed service', 'Pi'] as const)(
        'keeps the private payload cwd out of the physical RunAs spawn through %s authorization', async variant => {
        await withTempDir('runner-private-cwd-', async root => {
            const memberHome = join(root, 'member-home');
            await mkdir(memberHome, { mode: 0o700 });
            const cwd = await realpath(memberHome);
            const unavailable = createUnavailablePluginServices();
            const controller = new AbortController();
            const memberIdentity = { ...deriveAgentIsolationMemberIdentity({ homeServerIdentityId: 'home',
                requester: { serverId: 'home', accountId: 'member', machineId: 'machine', installationId: 'installation' } }),
                home: cwd, agentUid: 994, agentGid: 994 };
            const runtimeHome = join(cwd, 'runtime');
            const pi = buildPiRpcLaunch({ happierToolsExtension: { extensionPath: join(runtimeHome, 'tools.mjs'), configPath: join(runtimeHome, 'tools.json') } });
            const openCode = buildOpenCodeManagedServerSpawnSpec({ id: 'fixture', dialect: 'v2', systemToolId: 'opencode-cli' });
            if (openCode.mode.kind !== 'spawn') throw new Error('Expected owned OpenCode server');
            if (openCode.clientAccess?.kind !== 'hostBasic') throw new Error('Expected managed OpenCode authentication');
            const passwordKey = openCode.clientAccess.injectPasswordEnvironmentKey;
            if (!passwordKey) throw new Error('Expected managed OpenCode password injection');
            const password = 'fixture-managed-server-password';
            const selectedProvider = { HAPPIER_TEST_SELECTED_PROVIDER_KEY: 'fixture-provider-credential' };
            const inheritedMarker = 'EXEC_INHERITED_MARKER';
            const hostPolicy = { FIXTURE_HOST_POLICY: 'read-only' };
            const requiredFiles = variant === 'Pi' ? pi.requiredFiles : variant === 'OpenCode managed service' ? openCode.mode.launch.requiredFiles : undefined;
            const args = variant === 'Pi' ? pi.args : variant === 'OpenCode managed service' ? openCode.mode.launch.args ?? [] : ['--version'];
            let selectedMaterials: { relativePath: string; contentBase64: string }[] = [];
            const agentIsolation = { read: () => ({ enabled: true,
                status: { kind: 'effective' as const, platform: 'linux' as const, agentUser: 'happier-agent' },
                workspaceRoots: [cwd], memberIdentity, localTransport: { agentUid: 994, agentGid: 994 },
                launch: { managedHappierBinaryPath: '/fixture/happier-private-cwd',
                    runtimeHome, selectedEnvironmentKeys: [inheritedMarker], selectedMaterials,
                    ...(variant === 'ordinary' ? { environment: selectedProvider, providerEnvironmentKeys: Object.keys(selectedProvider) } : {}),
                    sessionMcpContext: { v: 1 as const, socketPath: join(root, 'mcp.sock'), bearerToken: 'selected-session' } } }) };
            const exec = createStablePluginExecService({ signal: controller.signal,
                isOccurrenceCurrent: () => true, resolveExecutable: async () => ({ command: process.execPath }),
                resolvePath: async () => cwd, environment: { UNSELECTED_AMBIENT: 'fixture-ambient' } });
            const services = { ...unavailable, exec, availability: (id: Parameters<typeof unavailable.availability>[0]) =>
                id === 'exec' ? { status: 'available' as const } : unavailable.availability(id) };
            const host = createRunnerDaemonPluginServicesHost({ createInvocation: async () => ({
                services, agentIsolation, prepareAgentNativeLaunch: async () => undefined, resourceDescriptors: {},
                subscriptionCapabilities: { settingsWatch: false, eventSubscriptions: [], resourceWatches: [], notificationPreferencesWatch: false },
                dispose() {}, authorizeOperation: () => true, executeCurrentGlobalAction: async () => null,
                currentGlobalMcp: services.mcp, currentGlobalExternalSessions: services.sessions.external,
            }) });
            const binding = createAgentSessionRunnerFactoryBinding({
                v: 1, pluginId: 'fixture.plugin', pluginVersion: '1.0.0', agentId: 'fixture.agent', localAgentId: 'agent',
                sourceCustody: { kind: 'managed', immutableGenerationId: 'generation-1', installSource: 'localPath' },
                locator: { module: './agent.js', export: 'createRuntime', runtimeApiVersion: 1 },
                normalizedModulePath: '/plugins/fixture/agent.js', loadMode: 'immutable-js',
            });
            let authorizePreparedLaunch: import('@/plugins/runtime/invocation/services/exec').HostPreparedPluginExecLaunchAuthorizer | undefined;
            const runnerServices = await prepareRunnerDaemonPluginServices({
                invocationId: 'private-cwd', signal: controller.signal, local: unavailable,
                readLaunchEnvironment: () => ({ [inheritedMarker]: 'runner-ambient' }),
                bindManagedServices: input => {
                    authorizePreparedLaunch = input.authorizePreparedLaunch;
                    return unavailable.managedServices;
                },
                dispatch: async (operation, options) => {
                    const result = await host.dispatch({ sessionId: 'session-1',
                        runner: { pid: 123, processStartTimeMs: 1, processCommandHash: '4'.repeat(64), snapshotIdentity: 'snapshot-1' },
                        retainedAgent: binding, operation: RunnerDaemonPluginServiceOperationV1Schema.parse(operation), signal: options?.signal });
                    AgentRuntimeDaemonServiceResponseV1Schema.parse({ ok: true, result });
                    return decodeRunnerDaemonPluginServiceWireValueV1(result.value);
                },
            });
            try {
                if (variant === 'Pi') {
                    await expect(authorizeResolvedAgentNativeExecLaunchForHost(runnerServices.exec,
                        { command: process.execPath, args, cwd, env: {}, requiredFiles }, undefined, undefined, 'exec'))
                        .rejects.toMatchObject({ code: 'agent_launch_required_file_unavailable' });
                    selectedMaterials = [{ relativePath: 'tools.mjs', contentBase64: '' }, { relativePath: 'tools.json', contentBase64: '' }];
                }
                const result = variant === 'ordinary'
                    ? await runnerServices.exec.run({ executable, args: ['--version'], cwd: { root: 'workspace', relativePath: '' },
                        env: hostPolicy, unsetEnvKeys: [inheritedMarker, 'FIXTURE_HOST_POLICY', 'happier_test_selected_provider_key'] })
                    : variant === 'OpenCode managed service'
                    ? await (async () => {
                        if (!authorizePreparedLaunch) throw new Error('Expected managed launch authorization');
                        // Shape of the request after the supervisor injects its per-launch credential.
                        const request = { executable, args, cwd: { root: 'workspace' as const, relativePath: '' },
                            env: { [passwordKey]: password }, requiredFiles, stdin: new Uint8Array() };
                        const installed = installPreauthorizedPluginExecSpawnForHost(exec, request, { command: process.execPath },
                            authorizePreparedLaunch);
                        try { return await exec.run(request); }
                        finally { installed.dispose(); }
                    })()
                    : await (async () => {
                        const launch = await authorizeResolvedAgentNativeExecLaunchForHost(runnerServices.exec,
                            { command: process.execPath, args, cwd, env: {}, requiredFiles, stdin: new Uint8Array() },
                            undefined, undefined, 'exec');
                        const supervised = spawnAuthorizedHostExecLaunchForHost(launch);
                        try { return await supervised.handle.wait(); }
                        finally { await supervised.dispose(); await launch.release(); }
                    })();
                expect(result.termination.observed).toEqual({ kind: 'exit', exitCode: 0 });
                const output = JSON.parse(new TextDecoder().decode(result.stdout));
                const frame = await readAgentLaunchFrame(Readable.from([Buffer.from(output.frame, 'base64')], { objectMode: false }));
                expect(frame).toMatchObject({ cwd, executable: process.execPath, args: variant === 'ordinary' ? ['--version'] : [...args],
                    nativeIdentity: { username: memberIdentity.username, home: cwd, agentUid: 994, agentGid: 994 } });
                expect(output.cwd).toBe(process.cwd());
                if (variant === 'ordinary') {
                    expect(frame.environment).toMatchObject({ ...selectedProvider, ...hostPolicy, [inheritedMarker]: 'runner-ambient' });
                    expect(frame).toHaveProperty('unsetEnvKeys', [inheritedMarker, 'FIXTURE_HOST_POLICY', 'happier_test_selected_provider_key']);
                    expect(frame).toHaveProperty('preserveEnvKeys', expect.arrayContaining([...Object.keys(hostPolicy), ...Object.keys(selectedProvider)]));
                }
                if (variant === 'OpenCode managed service') {
                    expect(frame.environment).not.toHaveProperty('UNSELECTED_AMBIENT');
                    expect(frame.environment).toHaveProperty(passwordKey, password);
                }
            } finally { controller.abort(); await host.dispose(); }
        });
    });

    it.each([
        { scenario: 'starts a write-denied native OpenCode Run', env: undefined, starts: true },
        { scenario: 'refuses raw OpenCode config in a write-denied Run', starts: false,
            env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ provider: { personal: { options: { apiKey: 'unprepared-key' } } } }) } },
        { scenario: 'prepares an attached Run in its explicit Project folder', env: undefined, starts: true, explicitProject: true },
    ])('$scenario through the runner bridge', async ({ env, starts, explicitProject }) => {
        await withTempDir('runner-run-policy-', async root => {
            const project = join(root, 'project');
            await mkdir(project);
            const controller = new AbortController();
            const unavailable = createUnavailablePluginServices();
            const exec = createStablePluginExecService({ signal: controller.signal, environment: { EXEC_INHERITED_MARKER: 'ambient' },
                isOccurrenceCurrent: () => true, resolveExecutable: async () => ({ command: process.execPath }),
                resolvePath: async path => resolvePluginPathWithinRoots({ workspace: root, pluginData: root,
                    projects: new Map([['project', project]]) }, path) });
            const services = { ...unavailable, exec, availability: (id: Parameters<typeof unavailable.availability>[0]) =>
                id === 'exec' ? { status: 'available' as const } : unavailable.availability(id) };
            // A native-model Run: OpenCode declares its Provider keys, and no Provider was prepared.
            const run = createExecutionRunNativeOperationOwner({
                ingress: { signal: controller.signal }, providerEnvironmentKeys: OPENCODE_PROVIDER_OWNED_ENV_KEYS,
                agentIsolation: { read: () => ({ enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] }) },
                resolveRequesterIdentity: async () => ({ kind: 'isolated', separationRequired: false, accountAutomation: true,
                    requester: { serverId: 'home', accountId: 'requester', machineId: 'machine', installationId: 'installation' } }),
                machine: {
                    readMemberFolderOwner: async () => { throw new Error('Unexpected member folder lookup'); },
                    prepareNativeOperation: async () => { throw new Error('Unexpected OS preparation'); },
                },
            });
            const host = createRunnerDaemonPluginServicesHost({ createInvocation: async () => ({
                services, prepareAgentNativeLaunch: async () => undefined, resourceDescriptors: {},
                prepareNativeOperation: async (signal, cwd, launch) => {
                    const prepared = await run.prepareNativeOperation(cwd ?? root, signal, 'review-run', launch);
                    if (explicitProject) expect(prepared?.workingDirectory).toBe(project);
                    return prepared;
                },
                subscriptionCapabilities: { settingsWatch: false, eventSubscriptions: [], resourceWatches: [], notificationPreferencesWatch: false },
                dispose() {}, authorizeOperation: () => true, executeCurrentGlobalAction: async () => null,
                currentGlobalMcp: services.mcp, currentGlobalExternalSessions: services.sessions.external,
            }) });
            const binding = createAgentSessionRunnerFactoryBinding({
                v: 1, pluginId: 'fixture.plugin', pluginVersion: '1.0.0', agentId: 'fixture.agent', localAgentId: 'agent',
                sourceCustody: { kind: 'managed', immutableGenerationId: 'generation-1', installSource: 'localPath' },
                locator: { module: './agent.js', export: 'createRuntime', runtimeApiVersion: 1 },
                normalizedModulePath: '/plugins/fixture/agent.js', loadMode: 'immutable-js',
            });
            let authorizePreparedLaunch: import('@/plugins/runtime/invocation/services/exec').HostPreparedPluginExecLaunchAuthorizer | undefined;
            const runnerServices = await prepareRunnerDaemonPluginServices({
                invocationId: 'review-run', signal: controller.signal, local: unavailable,
                bindManagedServices: input => {
                    authorizePreparedLaunch = input.authorizePreparedLaunch;
                    return unavailable.managedServices;
                },
                dispatch: async (operation, options) => {
                    const result = await host.dispatch({ sessionId: 'session-1',
                        runner: { pid: 123, processStartTimeMs: 1, processCommandHash: '4'.repeat(64), snapshotIdentity: 'snapshot-1' },
                        retainedAgent: binding, operation: RunnerDaemonPluginServiceOperationV1Schema.parse(operation), signal: options?.signal });
                    AgentRuntimeDaemonServiceResponseV1Schema.parse({ ok: true, result });
                    return decodeRunnerDaemonPluginServiceWireValueV1(result.value);
                },
            });
            if (explicitProject) {
                try {
                    const launched = await runnerServices.exec.run({ executable, args: ['-e', 'process.stdout.write(process.cwd())'],
                        cwd: { root: 'project', projectId: 'project', relativePath: '' } });
                    expect(new TextDecoder().decode(launched.stdout)).toBe(await realpath(project));
                } finally { controller.abort(); await run.disposeNativeOperation(); await host.dispose(); }
                return;
            }
            if (!authorizePreparedLaunch) throw new Error('Expected managed launch authorization');
            const spec = buildOpenCodeManagedServerSpawnSpec({ id: 'review', dialect: 'v2', systemToolId: 'opencode-cli',
                workspaceWrites: 'deny', env });
            if (spec.mode.kind !== 'spawn') throw new Error('Expected owned OpenCode server');
            const request = { ...spec.mode.launch, stdin: new Uint8Array(),
                unsetEnvKeys: ['OPENCODE_CONFIG_CONTENT', 'OPENCODE_PERMISSION', 'EXEC_INHERITED_MARKER'],
                args: ['-e', 'process.stdout.write(JSON.stringify([process.env.OPENCODE_CONFIG_CONTENT,'
                    + 'process.env.OPENCODE_PERMISSION,Object.hasOwn(process.env,"EXEC_INHERITED_MARKER")]))'] };
            const installed = installPreauthorizedPluginExecSpawnForHost(exec, request, { command: process.execPath }, authorizePreparedLaunch);
            try {
                const launched = exec.run(request);
                if (!starts) {
                    await expect(launched).rejects.toMatchObject({ code: 'credential_scope_denied' });
                    return;
                }
                const [config, permission, inheritedMarker] = JSON.parse(new TextDecoder().decode((await launched).stdout));
                expect(inheritedMarker).toBe(false);
                expect(JSON.parse(config).permission).toMatchObject({ edit: 'deny' });
                expect(JSON.parse(permission)).toMatchObject({ edit: 'deny' });
            } finally { installed.dispose(); controller.abort(); await run.disposeNativeOperation(); await host.dispose(); }
        });
    });

    it.each(['daemon that tells it', 'daemon of an earlier version'] as const)(
        "tells a Run's Session about an open setup question it starts to hear of late, also after losing the watch: %s", async daemon => {
        await withTempDir('runner-setup-question-', async root => {
            const knows = daemon === 'daemon that tells it';
            const controller = new AbortController();
            const unavailable = createUnavailablePluginServices();
            const exec = createStablePluginExecService({ signal: controller.signal, isOccurrenceCurrent: () => true,
                resolveExecutable: async () => ({ command: process.execPath }), resolvePath: async () => root });
            const services = { ...unavailable, exec, availability: (id: Parameters<typeof unavailable.availability>[0]) =>
                id === 'exec' ? { status: 'available' as const } : unavailable.availability(id) };
            const question = createRunSetupQuestion();
            // Open before this Session's process listens at all.
            question.set(true);
            const answered = Promise.withResolvers<void>();
            const host = createRunnerDaemonPluginServicesHost({ createInvocation: async () => ({
                services, resourceDescriptors: {}, watchProjectSetupQuestion: question.watch,
                prepareAgentNativeLaunch: async () => { await answered.promise; question.set(false); return undefined; },
                subscriptionCapabilities: { settingsWatch: false, eventSubscriptions: [], resourceWatches: [], notificationPreferencesWatch: false },
                dispose() {}, authorizeOperation: () => true, executeCurrentGlobalAction: async () => null,
                currentGlobalMcp: services.mcp, currentGlobalExternalSessions: services.sessions.external,
            }) });
            const binding = createAgentSessionRunnerFactoryBinding({
                v: 1, pluginId: 'fixture.plugin', pluginVersion: '1.0.0', agentId: 'fixture.agent', localAgentId: 'agent',
                sourceCustody: { kind: 'managed', immutableGenerationId: 'generation-1', installSource: 'localPath' },
                locator: { module: './agent.js', export: 'createRuntime', runtimeApiVersion: 1 },
                normalizedModulePath: '/plugins/fixture/agent.js', loadMode: 'immutable-js',
            });
            const lost = Promise.withResolvers<never>();
            void lost.promise.catch(() => {});
            let waits = 0;
            const told: boolean[] = [];
            const runnerServices = await prepareRunnerDaemonPluginServices({
                invocationId: 'waiting-run', signal: controller.signal, local: unavailable,
                onProjectSetupQuestion: open => { told.push(open); },
                isAuthorityTransitionError: error => isPluginError(error) && error.code === 'fixture_transition',
                dispatch: async (operation, options) => {
                    if (!knows && operation.kind === 'plugin_exec.launch.setup_question.open_v1') {
                        throw new PluginError({ code: 'agent_runtime_daemon_service_request_invalid', message: 'Unknown operation' });
                    }
                    const answer = host.dispatch({ sessionId: 'session-1',
                        runner: { pid: 123, processStartTimeMs: 1, processCommandHash: '4'.repeat(64), snapshotIdentity: 'snapshot-1' },
                        retainedAgent: binding, operation: RunnerDaemonPluginServiceOperationV1Schema.parse(operation), signal: options?.signal });
                    // The first wait delivers the open question, the second is the one that gets lost.
                    const result = await (operation.kind === 'plugin_services.subscription.next_v1' && ++waits === 2
                        ? Promise.race([answer, lost.promise]) : answer);
                    AgentRuntimeDaemonServiceResponseV1Schema.parse({ ok: true, result });
                    return decodeRunnerDaemonPluginServiceWireValueV1(result.value);
                },
            });
            try {
                const launching = authorizeResolvedAgentNativeExecLaunchForHost(runnerServices.exec,
                    { command: process.execPath, args: ['--version'], cwd: root, env: {} }, undefined, undefined, 'exec');
                void launching.catch(() => {});
                if (knows) {
                    await expect.poll(() => told).toEqual([true]);
                    // The watch is lost while the launch still waits: nothing is claimed until a new one says it again.
                    lost.reject(new PluginError({ code: 'fixture_transition', message: 'Daemon authority changed' }));
                    await expect.poll(() => told).toEqual([true, false, true]);
                }
                answered.resolve();
                await (await launching).release();
                expect(told).toEqual(knows ? [true, false, true, false] : []);
            } finally { controller.abort(); await host.dispose(); }
        });
    });

    it('transports only host-recognized native purpose and captures the final tuple through the strict daemon protocol', async () => {
        await withTempDir('runner native qualifier ', async root => {
            await writeFile(join(root, 'mise.toml'), '[env]\nKEEP = "native"\n');
            const unavailable = createUnavailablePluginServices();
            let isolationEnabled = false;
            const agentIsolation = { read: () => ({ enabled: isolationEnabled,
                status: { kind: 'unavailable' as const, code: 'launch_probe_failed' as const }, workspaceRoots: [root] }) };
            let projectAssociated = true;
            const resolvedRelease = vi.fn();
            const nativeRun = vi.fn(async () => ({ exitCode: 0, stdout: 'KEEP=native\0NATIVE=ready\0' }));
            const prepareAgentNativeLaunch = vi.fn<HostAgentNativeLaunchPreparation>(async (_signal, cwd, environment) => {
                if (!projectAssociated) return undefined;
                expect(cwd).toBe(root);
                expect(environment).toMatchObject({ KEEP: 'request', REMOVE: 'old' });
                return { projectLaunch: { status: 'ready', reviewedEffectDigest: 'effect-current', toolchain: {
                    selection: { kind: 'toolchain', tool: 'mise', configPath: 'mise.toml' }, platform: 'linux',
                    io: { resolveTool: async () => ({ executablePath: '/native/mise', version: '2026.10.4' }), run: nativeRun },
                } } };
            });
            const exec = createStablePluginExecService({ environment: { REMOVE: 'old' },
                signal: new AbortController().signal, isOccurrenceCurrent: () => true,
                resolveExecutable: async () => ({ command: process.execPath, release: resolvedRelease }), resolvePath: async () => root,
            });
            const services = { ...unavailable, exec, availability: (id: Parameters<typeof unavailable.availability>[0]) =>
                id === 'exec' ? { status: 'available' as const } : unavailable.availability(id) };
            const host = createRunnerDaemonPluginServicesHost({ createInvocation: async () => ({
                services, prepareAgentNativeLaunch, agentIsolation, resourceDescriptors: {},
                subscriptionCapabilities: { settingsWatch: false, eventSubscriptions: [], resourceWatches: [], notificationPreferencesWatch: false },
                dispose() {}, authorizeOperation: () => true, executeCurrentGlobalAction: async () => null,
                currentGlobalMcp: services.mcp, currentGlobalExternalSessions: services.sessions.external,
            }) });
            const binding = createAgentSessionRunnerFactoryBinding({
                v: 1, pluginId: 'fixture.plugin', pluginVersion: '1.0.0', agentId: 'fixture.agent', localAgentId: 'agent',
                sourceCustody: { kind: 'managed', immutableGenerationId: 'generation-1', installSource: 'localPath' },
                locator: { module: './agent.js', export: 'createRuntime', runtimeApiVersion: 1 },
                normalizedModulePath: '/plugins/fixture/agent.js', loadMode: 'immutable-js',
            });
            const controller = new AbortController();
            const openRunnerServices = (sessionId: string, environment: NodeJS.ProcessEnv) => runAddedHostedSession({
                environment: { ...process.env, ...environment },
                workingDirectory: root, end() {},
            }, () => prepareRunnerDaemonPluginServices({
                processOwner: { kind: 'session', sessionId },
                invocationId: `native-launch-${sessionId}`, signal: controller.signal,
                readLaunchEnvironment: () => ({ RUNNER_ONLY_MARKER: 'runner-ambient', keep: 'inherited-alias' }),
                dispatch: async (operation, options) => {
                    const result = await host.dispatch({ sessionId,
                        runner: { pid: 123, processStartTimeMs: 1, processCommandHash: '4'.repeat(64), snapshotIdentity: 'snapshot-1' },
                        retainedAgent: binding, operation: RunnerDaemonPluginServiceOperationV1Schema.parse(operation), signal: options?.signal });
                    AgentRuntimeDaemonServiceResponseV1Schema.parse({ ok: true, result });
                    return decodeRunnerDaemonPluginServiceWireValueV1(result.value);
                },
                local: { availability: unavailable.availability, logger: unavailable.logger, sessions: unavailable.sessions,
                    managedServices: unavailable.managedServices, machineProvisioners: unavailable.machineProvisioners,
                    exec: unavailable.exec, interactions: unavailable.interactions, targetedContributions: unavailable.targetedContributions,
                    composerContent: unavailable.composerContent, backgroundServices: unavailable.backgroundServices, deploymentSource: unavailable.deploymentSource },
            }));
            const runnerServices = await openRunnerServices('session-1', {
                DBUS_SESSION_BUS_ADDRESS: 'unix:path=/runner/bus', XDG_RUNTIME_DIR: undefined,
            });
            try {
                const request = { executable, cwd: root, env: { KEEP: 'request' }, args: ['-e',
                    'process.stdout.write(JSON.stringify({keep:process.env.KEEP,native:process.env.NATIVE,remove:process.env.REMOVE,bus:process.env.DBUS_SESSION_BUS_ADDRESS,runtime:process.env.XDG_RUNTIME_DIR}))'] };
                const forgedOptions = { signal: controller.signal, agentNativeLaunch: true };
                const generic = await runnerServices.exec.run(request, forgedOptions);
                expect(JSON.parse(new TextDecoder().decode(generic.stdout))).toEqual({ keep: 'request', remove: 'old' });
                expect(prepareAgentNativeLaunch).not.toHaveBeenCalled();
                const directUnsets = await runnerServices.exec.run({ ...request, unsetEnvKeys: ['KEEP', 'RUNNER_ONLY_MARKER'],
                    args: ['-e', 'process.stdout.write(JSON.stringify([process.env.KEEP,Object.hasOwn(process.env,"RUNNER_ONLY_MARKER"),'
                        + 'Object.keys(process.env).includes("keep")]))'] });
                expect(JSON.parse(new TextDecoder().decode(directUnsets.stdout))).toEqual(['request', false, false]);
                const nativeLaunch = issueAgentNativeLaunchQualifierForHost(runnerServices.exec);
                const native = await runnerServices.exec.run(request, { nativeLaunch });
                expect(JSON.parse(new TextDecoder().decode(native.stdout))).toEqual({ keep: 'native', native: 'ready' });
                projectAssociated = false;
                const other = await openRunnerServices('session-2', {
                    DBUS_SESSION_BUS_ADDRESS: 'unix:path=/other/bus', XDG_RUNTIME_DIR: '/other/runtime',
                });
                const [direct, resolved] = await Promise.all([
                    runnerServices.exec.run(request, { nativeLaunch }),
                    authorizeResolvedAgentNativeExecLaunchForHost(other.exec, {
                        command: process.execPath, args: [], cwd: root, env: {}, release() {},
                    }, undefined, issueAgentNativeLaunchQualifierForHost(other.exec)),
                ]);
                try {
                    expect(resolved.env.DBUS_SESSION_BUS_ADDRESS).toBe(process.platform === 'linux' ? 'unix:path=/other/bus' : undefined);
                    expect(resolved.env.XDG_RUNTIME_DIR).toBe(process.platform === 'linux' ? '/other/runtime' : undefined);
                } finally {
                    await resolved.release();
                }
                expect(direct.termination.observed).toEqual({ kind: 'exit', exitCode: 0 });
                expect(JSON.parse(new TextDecoder().decode(direct.stdout))).toEqual({
                    keep: 'request', remove: 'old',
                    ...(process.platform === 'linux' ? { bus: 'unix:path=/runner/bus' } : {}),
                });
                projectAssociated = true;
                const release = vi.fn();
                // Binary launch input is valid above the generic response's former base64 string ceiling.
                const providerInput = new Uint8Array(50_000).fill(7);
                const final = await authorizeResolvedAgentNativeExecLaunchForHost(runnerServices.exec, {
                    command: process.execPath, args: ['--opaque', 'spaces "quotes" \\'], cwd: root,
                    env: { KEEP: 'request', REMOVE: 'old' }, stdin: providerInput,
                    timeoutMs: 999, maxStdoutBytes: 1000, maxStderrBytes: 2000, release,
                }, undefined, nativeLaunch);
                expect(final).toMatchObject({ command: process.execPath, args: ['--opaque', 'spaces "quotes" \\'], cwd: root,
                    env: { KEEP: 'native', NATIVE: 'ready' }, stdin: providerInput, timeoutMs: 999,
                    maxStdoutBytes: 1000, maxStderrBytes: 2000 });
                expect(final.env).not.toHaveProperty('REMOVE');
                await final.release(); await final.release();
                expect(release).toHaveBeenCalledOnce();
                expect(nativeRun).toHaveBeenCalledTimes(2);
                // Custom ACP supplies an explicit undefined requiredFiles key.
                // Initialize a real ACP subprocess after the runner/daemon hop.
                const script = writeAcpTestAgentScript({ dir: root, fileName: 'custom-acp.mjs', source: `
                    import { createInterface } from 'node:readline';
                    for await (const line of createInterface({ input: process.stdin })) {
                        const r = JSON.parse(line); if (r.id === undefined) continue;
                        const result = r.method === 'initialize' ? { protocolVersion: 1, agentCapabilities: {} }
                            : r.method === 'session/new' ? { sessionId: 'custom-ready' } : {};
                        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: r.id, result }) + '\\n');
                    }
                ` });
                const session = await createPublicAcpSession({ kind: 'create', sessionId: 'custom', cwd: root },
                    { transport: { kind: 'stdio', executable } }, {
                        pluginId: 'fixture.plugin', agentId: 'custom', signal: controller.signal, isCurrent: () => true,
                        exec: runnerServices.exec, nativeLaunch,
                        resolveHostLaunch: () => ({ command: process.execPath, args: [script],
                            env: { KEEP: 'request', REMOVE: 'old' }, unsetEnv: [], timeouts: {}, release() {} }),
                        systemTools: { resolve: async () => { throw new Error('Already resolved'); } },
                        interactions: { async request() { throw new Error('Unexpected interaction'); } },
                        media: { async registerSourceRoot() { throw new Error('Unexpected media'); } },
                        models: { bind: () => ({ dispose() {} }) }, modes: { bind: () => ({ dispose() {} }) },
                    });
                await session.dispose();
                const redaction = createProviderRedactionLease({ values: [] });
                const managedOwner = createManagedServicesOwner({
                    registerRawForRedaction: (_scope, value) => redaction.add([value]),
                    processSupervisorHost: createManagedServiceProcessSupervisorHost({ custodyOwner: 'daemon' }),
                    dependencies: createUnavailableManagedServices().dependencies, resolveScope: scope => scope,
                });
                const serverExec = createStablePluginExecService({ signal: controller.signal, isOccurrenceCurrent: () => true,
                    environment: { REMOVE: 'old' }, resolvePath: async () => root,
                    resolveExecutable: async () => ({ command: process.execPath }),
                    authorizeLaunch: (request, options) => authorizeResolvedAgentNativeExecLaunchForHost(runnerServices.exec, {
                        command: process.execPath, args: ['-e', `
                            require('node:http').createServer((req,res)=>res.end('{}')).listen(
                                Number(process.argv[process.argv.indexOf('--port')+1]), '127.0.0.1');
                        `, '--', ...(request.args ?? [])], cwd: root,
                        env: { REMOVE: 'old', ...request.env }, requiredFiles: request.requiredFiles,
                    }, options?.signal, undefined, 'managedService'),
                });
                const managed = managedOwner.bindScope({ occurrenceId: 'opencode-ready', pluginId: 'fixture.plugin',
                    contributionQualifiedId: 'fixture.plugin/agents/opencode', operationId: 'session',
                    signal: controller.signal, isOccurrenceCurrent: () => true }, serverExec);
                try {
                    const service = await managed.supervise(buildOpenCodeManagedServerSpawnSpec({ id: 'opencode-ready',
                        dialect: 'v2', systemToolId: 'opencode-cli', additionalEnv: { KEEP: 'request' } }));
                    try { await service.waitUntilHealthy(); }
                    finally { await service.dispose(); }
                } finally { await managedOwner.dispose(); redaction.close(); }


                isolationEnabled = true;
                await expect(authorizeResolvedAgentNativeExecLaunchForHost(runnerServices.exec, {
                    command: process.execPath, args: ['-e', 'process.exit(0)'], cwd: root, env: { KEEP: 'request', REMOVE: 'old' },
                }, undefined, nativeLaunch)).rejects.toMatchObject({ code: 'agent_isolation_unavailable' });
            } finally { controller.abort(); await host.dispose(); }
        });
    });
});
