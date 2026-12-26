import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import fastify, { type FastifyRequest } from 'fastify';
import tweetnacl from 'tweetnacl';
import { expect, it, vi } from 'vitest';
import { safeBashSingleQuote } from '@happier-dev/cli-common/ssh';
import { PresentUserApprovalRequiredError } from '@happier-dev/cli-common/homeEnrollment';
import { createHostReviewedChildPortV1 } from '@happier-dev/protocol/actions/actionExecutor';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import { AUTHORITY_CEILING_HEADER_V1 } from '@happier-dev/protocol/actions/invocationAuthority';
import {
    EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER, EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER,
    ExternalActionExecutionAuthorizationV1Schema,
} from '@happier-dev/protocol/actions/externalActionApi';
import { decodeExternalActionHttpBodyV1, verifyExternalActionMachineRequestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { ManagedMachineV1Schema } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { PluginAvailabilityActionHttpPathsV1 } from '@happier-dev/protocol/plugins/availability';
import { readMachineProvisionerActionRolesV1 } from '@happier-dev/protocol/plugins/contributions/machineProvisioners';
import { AuthStatusEnvelopeSchema, SessionControlEnvelopeErrorSchema } from '@happier-dev/protocol/sessions/control/contract';
import { DoctorSnapshotDaemonStatusSchema } from '@happier-dev/protocol/diagnostics/doctorSnapshot';
import { createAccountServerActionDeps } from '@/api/accountServerActionDeps';
import { getLiveSystemTasksRunnerAdapter } from '@/capabilities/systemTasks/liveSystemTasksRunner';
import { configuration } from '@/configuration';
import { projectRequesterAccountActionAuthorization } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { normalizePluginManifestV2 } from '@/plugins/manifest/normalize';
import { fixture as managedFixture } from '@/plugins/runtime/invocation/actions/managedCustody.testkit';
import { createAccountEncryptionCurrentnessFixture } from '@/testkit/backends/sessionFixtures';
import { installAxiosFastifyAdapter } from '@/testkit/http/axiosAdapter';
import { createServerUrlServerFeaturesSnapshotStore } from '@/features/serverFeaturesSnapshotStore';

import { createLinuxGuestEnvironment } from '../../../../../packages/plugin-sdk/src/testing/linuxGuestEnvironment';

const execFileAsync = promisify(execFile);

it.skipIf(process.platform === 'win32').each(['installed', 'separate'] as const)('replays signed Agent Retry with %s requester custody without allocating a new guest', async custody => {
    const app = fastify();
    const serverHttpBaseUrl = 'https://retained-retry.test';
    const serverId = 'route-home';
    const homeId = `srv_${'r'.repeat(32)}`;
    const actionId = MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1;
    const token = (sub: string) => `header.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.signature`;
    const requester = { token: token('requester'), encryption: null };
    const custodian = custody === 'installed' ? requester : { token: token('installed-account'), encryption: null };
    const keys = tweetnacl.sign.keyPair();
    const target = { kind: 'machine', machineId: 'session-host' } as const;
    const actionCaller = { kind: 'session', sessionId: 'source-session', starterDepth: 0, turnDepth: 0 } as const;
    const requestId = 'retry-request';
    const retainedRequestId = 'original-creation';
    const input = { homeId, managedId: 'managed-guest', expectedIntentRevision: 7 };
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'admitted-retry', binding: {
        accountId: 'requester', custodianAccountId: 'requester', authentication: { kind: 'account', tokenEpoch: 0 },
        accountEncryptionMode: 'plain', serverIdentityId: homeId, machineId: target.machineId, installationId: 'source-installation',
        actionId, requestId, requestEnvelopeDigest: 'a'.repeat(43), target, managedAdmission: { actionId, input },
        sessionActionOrigin: { v: 1, caller: actionCaller, requestId, sourceTurnId: 'source-turn', callerPermissionMode: null },
        sessionActionSource: { machineId: target.machineId, installationId: 'source-installation' },
    } });
    const base = managedFixture({ nativeTransport: true });
    const manifest = normalizePluginManifestV2({ ...base.manifest, contributes: { ...base.manifest.contributes,
        actions: base.manifest.contributes.actions.map(action => ({ ...action, hostAccess: undefined,
            execution: { target: 'account', account: { artifactId: 'native', exportName: 'activate' } } })),
    } });
    const provisioner = manifest.contributes.machineProvisioners[0]!;
    const provider = { pluginId: manifest.id, localId: provisioner.id };
    const roles = readMachineProvisionerActionRolesV1(provisioner);
    const launch = { provider, schemaVersion: 1, name: 'Retained Guest', choices: {} };
    const resource = { contributionRef: provider, schemaVersion: 1, value: { guest: 'same-instance' } };
    let machine = ManagedMachineV1Schema.parse({
        id: input.managedId, homeId, custodianAccountId: 'requester', launch, resource,
        enrolledMachineId: 'same-guest', enrollmentIdentity: { kind: 'existingUser', role: 'personal' },
        allocation: 'bound', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 7,
        retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
        reviewedFacts: { launch, provisioner, optionStatus: 'current', prerequisites: [], billing: provisioner.billing,
            retentionCapabilities: provisioner.retention, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
    });
    const paths: string[] = [];
    const native: string[] = [];
    const checkProof = (request: FastifyRequest) => {
        paths.push(request.url);
        const frame = decodeExternalActionHttpBodyV1(request.body);
        const headers = frame?.headers ?? request.headers;
        const body = frame ? frame.body : request.body;
        expect(request.headers.authorization).toBeUndefined();
        expect(headers[EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER]).toBe(authorization.token);
        expect(verifyExternalActionMachineRequestV1({ authorizationToken: authorization.token, effectActionId: actionId, target,
            installationId: authorization.binding.installationId, requestId, method: request.method, path: request.url, body,
            signature: String(headers[EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER]), publicKey: keys.publicKey })).toBe(true);
        return body;
    };
    app.get('/v1/account/encryption/currentness', async request => {
        expect(request.headers.authorization).toBe(`Bearer ${requester.token}`);
        return createAccountEncryptionCurrentnessFixture({ mode: 'plain' });
    });
    app.post('/v1/machines/managed/controller/context', async request => {
        expect(checkProof(request)).toEqual(input);
        return { machine, requestId: retainedRequestId };
    });
    app.post('/v1/machines/managed/controller/current', async request => {
        expect(checkProof(request)).toEqual({ ...input, requestId: retainedRequestId });
        return { machine };
    });
    app.post('/v1/machines/managed/controller/report', async request => {
        const body = checkProof(request);
        expect(body).toMatchObject({ ...input, requestId: retainedRequestId, result: { kind: 'bound', resource } });
        if (body && typeof body === 'object' && 'bootstrapInstalled' in body && body.bootstrapInstalled === true) {
            machine = { ...machine, bootstrapInstalled: true };
        }
        return { machine };
    });
    app.post(PluginAvailabilityActionHttpPathsV1['account.plugins.availability.intent.read'], async request => {
        expect(request.headers.authorization).toBe(`Bearer ${requester.token}`);
        return {
            availabilityCursor: 1, hostingCapability: { enabled: true, maxArtifactBytes: 1024, maxAccountBytes: 2048 },
            intent: { pluginId: provider.pluginId, desiredVersion: '1.0.0', enabled: true, offlineUiHosting: 'enabled',
                writableCollections: [], revision: 'intent-1' },
            release: { ref: { pluginId: provider.pluginId, version: '1.0.0' }, archiveDigestSha256: `sha256:${'a'.repeat(64)}`,
                normalizedManifest: manifest, collectionContracts: [], uiSlots: [],
                packageAssetArchive: { archiveDigestSha256: `sha256:${'b'.repeat(64)}`, resources: [] } }, uiArtifacts: [], packageAssets: [],
        };
    });
    if (custody === 'separate') app.addHook('onRequest', async request => {
        expect(request.headers.authorization).not.toBe(`Bearer ${custodian.token}`);
    });
    let allocations = 0;
    app.post('/v1/machines/managed/controller/submit', async () => { allocations++; return { machine }; });
    const restoreAxios = installAxiosFastifyAdapter({ app, origin: serverHttpBaseUrl });
    const temp = await mkdtemp(join(tmpdir(), 'happier-signed-account-retry-'));
    const guestHome = join(temp, 'guest');
    const payloadRoot = join(temp, 'payload');
    const installer = [
        'import { installVersionedPayload } from "@happier-dev/cli-common/firstPartyRuntime";',
        'const args = process.argv.slice(1); const value = flag => args[args.indexOf(flag) + 1];',
        'await installVersionedPayload({ componentId: value("--component"), channel: value("--channel"), versionId: value("--version"), payloadRoot: value("--payload-root"), processEnv: process.env, selectAsDefaultReleaseChannel: true });',
    ].join('\n');
    const executable = [
        '#!/bin/sh',
        `if [ "$1 $2" = "self __install-payload" ]; then exec ${safeBashSingleQuote(process.execPath)} --conditions=happier-source --import ${safeBashSingleQuote(createRequire(import.meta.url).resolve('tsx'))} --input-type=module -e ${safeBashSingleQuote(installer)} "$@"; fi`,
        'if [ "$1" = "--version" ]; then echo 0.3.0; exit 0; fi',
        'if [ "$1 $2" = "daemon status" ]; then echo \'{"daemon":{"running":true,"healthy":true},"service":{"installed":true},"auth":{"needsAuth":false,"machineId":"same-guest"}}\'; exit 0; fi',
        'if [ "$1 $2" = "daemon service" ]; then exit 0; fi',
        'exit 97',
        '',
    ].join('\n');
    const featureReads: (string | null)[] = [];
    const fetchBoundary = vi.spyOn(globalThis, 'fetch').mockImplementation(async (request, init) => {
        const url = new URL(request instanceof Request ? request.url : String(request));
        expect(url.origin).toBe(serverHttpBaseUrl);
        if (url.pathname.startsWith('/v1/features')) featureReads.push(new Headers(init?.headers).get('authorization'));
        return Response.json({ features: {}, capabilities: { serverIdentity: { serverIdentityId: homeId },
            guestCli: { source: 'home-payload', line: '0.3', channel: 'stable' } },
            homeConnectionDescriptor: { v: 1, homeServerIdentityId: homeId, canonicalServerUrl: serverHttpBaseUrl, revision: 1,
                endpoints: [{ kind: 'https', url: serverHttpBaseUrl }] } });
    });
    try {
        await mkdir(guestHome);
        const guestEnvironment = createLinuxGuestEnvironment(guestHome);
        await mkdir(payloadRoot);
        await writeFile(join(payloadRoot, 'happier'), executable);
        await writeFile(join(payloadRoot, 'package.json'), JSON.stringify({ version: '0.3.0' }));
        vi.stubEnv('HAPPIER_FIRST_PARTY_REMOTE_CLI_PAYLOAD_ROOT', payloadRoot);
        const admitted = await projectRequesterAccountActionAuthorization({ authorization, serverIdentityId: homeId,
            bootstrap: { credentials: requester, serverHttpBaseUrl, getBoundSessionId: () => actionCaller.sessionId,
                attribution: { accountId: 'requester', serverId, machineId: target.machineId, installationId: authorization.binding.installationId },
                isCurrent: async () => true } });
        expect(admitted).not.toBeNull();
        const context = { surface: 'agent', actionCaller, authority: 'account_automation', serverId, actionRequestId: requestId,
            runtimeAccountId: 'requester', externalActionTarget: target, externalActionExecutionAuthorization: admitted! } satisfies ActionExecutorContext;
        const port = createHostReviewedChildPortV1({ actionId, input, context,
            plan: { children: roles.map(({ role, action }) => ({ role, action: { pluginId: provider.pluginId, localId: action } })) },
            // External provider process boundary. The portable installer,
            // archived bytes, Home correlation and credential selection are real.
            execute: async body => {
                if (!body || typeof body !== 'object' || !('action' in body) || !('input' in body)
                    || !body.action || typeof body.action !== 'object' || !('localId' in body.action)
                    || !body.input || typeof body.input !== 'object') throw new Error('Expected native Action');
                const { localId } = body.action;
                const role = roles.find(candidate => candidate.action === localId)?.role;
                if (!role) throw new Error('Expected native role');
                native.push(role);
                if (role === 'bootstrap') return { ok: true, result: { kind: 'native', transport: { contributionRef: provider, schemaVersion: 1 } } };
                if (role === 'inspect') return { ok: true, result: { observedAt: 8, availability: 'present', power: 'running' } };
                if (role === 'putFile' && 'guestPath' in body.input && 'bytesBase64' in body.input) {
                    await mkdir(dirname(String(body.input.guestPath)), { recursive: true });
                    await writeFile(String(body.input.guestPath), Buffer.from(String(body.input.bytesBase64), 'base64'));
                    return { ok: true, result: { kind: 'confirmed' } };
                }
                if (role !== 'exec' || !('argv' in body.input) || !Array.isArray(body.input.argv)) throw new Error(`Unexpected native role ${role}`);
                const result = await execFileAsync('/bin/sh', body.input.argv.slice(1), { env: { ...process.env, ...guestEnvironment } })
                    .then(({ stdout, stderr }) => ({ exitCode: 0, stdout, stderr }), error => {
                        if (!(error instanceof Error) || !('code' in error) || typeof error.code !== 'number') throw error;
                        return { exitCode: error.code, stdout: 'stdout' in error ? String(error.stdout) : '',
                            stderr: 'stderr' in error ? String(error.stderr) : '' };
                    });
                return { ok: true, result: { termination: { observed: { kind: 'exit', exitCode: result.exitCode }, requestedBy: { kind: 'none' } },
                    stdoutBase64: Buffer.from(result.stdout).toString('base64'), stderrBase64: Buffer.from(result.stderr).toString('base64'),
                    stdoutTruncated: false, stderrTruncated: false } };
            } });
        const features = createServerUrlServerFeaturesSnapshotStore({ serverUrl: serverHttpBaseUrl, token: custodian.token });
        await features.refresh();
        const deps = createAccountServerActionDeps({ credentials: custodian, token: custodian.token, serverId, serverIdentityId: homeId, serverHttpBaseUrl,
            resolveServerFeaturesSnapshot: features.getSnapshot,
            externalActionMachineRequestPrivateKey: keys.secretKey, externalActionMachineInstallationId: authorization.binding.installationId });
        const execute = deps.managedMachineAction!;
        expect(await execute({ actionId, input, context: { ...context, externalActionExecutionAuthorization: authorization, hostReviewedChild: port } }))
            .toMatchObject({ ok: false, effectAttempted: false, failureCause: { errorCode: 'requester_account_custody_mismatch' } });
        expect(paths).toEqual([]);
        expect(native).toEqual([]);
        const beforeRetry = featureReads.length;
        const success = await execute({ actionId, input, context: { ...context, hostReviewedChild: port } });
        expect(success, JSON.stringify(success)).toEqual({ managedId: machine.id });
        expect(await readFile(join(guestHome, '.happier/cli/current/happier'), 'utf8')).toBe(executable);
        expect(machine.enrolledMachineId).toBe('same-guest');
        expect(native).toContain('bootstrap');
        expect(native).not.toContain('acquire');
        expect(allocations).toBe(0);
        const retryReads = featureReads.slice(beforeRetry);
        expect(retryReads.filter(header => header === `Bearer ${requester.token}`)).toHaveLength(custody === 'installed' ? 0 : 1);
        if (custody === 'separate') expect(retryReads).not.toContain(`Bearer ${custodian.token}`);
    } finally {
        fetchBoundary.mockRestore();
        vi.unstubAllEnvs();
        restoreAxios();
        await app.close();
        await rm(temp, { recursive: true, force: true });
    }
});

it.skipIf(process.platform === 'win32').each([
    { label: 'present_user', surface: 'ui' as const, authority: 'present_user' as const, expectsSuccess: true },
    { label: 'account_automation', surface: 'agent' as const, authority: 'account_automation' as const, expectsSuccess: false },
    { label: 'omitted authority', surface: 'ui' as const, authority: undefined, expectsSuccess: false },
    { label: 'an enrolled computer signing in again', surface: 'ui' as const, authority: 'present_user' as const, expectsSuccess: true, enrolled: 'signInAgain' as const },
    { label: 'an enrolled computer updating only', surface: 'ui' as const, authority: 'present_user' as const, expectsSuccess: true, enrolled: 'update' as const },
])('threads host-stamped authority (%s) through executeCliManagedAccountRetry into same-Account guest pairing approval', async scenario => {
    const app = fastify();
    const serverHttpBaseUrl = 'https://retained-retry-authority.test';
    const serverId = 'route-home';
    const homeId = `srv_${'u'.repeat(32)}`;
    const actionId = MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1;
    const accountId = 'requester';
    const requester = { token: `header.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`, encryption: null };
    const keys = tweetnacl.sign.keyPair();
    const target = { kind: 'machine', machineId: 'session-host' } as const;
    const actionCaller = scenario.surface === 'agent'
        ? ({ kind: 'session', sessionId: 'source-session', starterDepth: 0, turnDepth: 0 } as const)
        : undefined;
    const requestId = 'retry-authority-request';
    const retainedRequestId = 'original-creation';
    const enrolled = 'enrolled' in scenario ? scenario.enrolled : undefined;
    const input = { homeId, managedId: 'managed-guest-unenrolled', expectedIntentRevision: 7,
        ...(enrolled === 'signInAgain' ? { signInAgain: true as const } : {}) };
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({
        v: 1,
        token: 'admitted-retry-authority',
        binding: {
            accountId,
            custodianAccountId: accountId,
            authentication: { kind: 'account', tokenEpoch: 0 },
            accountEncryptionMode: 'plain',
            serverIdentityId: homeId,
            machineId: target.machineId,
            installationId: 'source-installation',
            actionId,
            requestId,
            requestEnvelopeDigest: 'a'.repeat(43),
            target,
            managedAdmission: { actionId, input },
            ...(actionCaller
                ? {
                    sessionActionOrigin: { v: 1, caller: actionCaller, requestId, sourceTurnId: 'source-turn', callerPermissionMode: null },
                    sessionActionSource: { machineId: target.machineId, installationId: 'source-installation' },
                }
                : {}),
        },
    });
    const base = managedFixture({ nativeTransport: true });
    const manifest = normalizePluginManifestV2({
        ...base.manifest,
        contributes: {
            ...base.manifest.contributes,
            actions: base.manifest.contributes.actions.map(action => ({
                ...action,
                hostAccess: undefined,
                execution: { target: 'account', account: { artifactId: 'native', exportName: 'activate' } },
            })),
        },
    });
    const provisioner = manifest.contributes.machineProvisioners[0]!;
    const provider = { pluginId: manifest.id, localId: provisioner.id };
    const roles = readMachineProvisionerActionRolesV1(provisioner);
    const launch = { provider, schemaVersion: 1, name: 'Unenrolled Retry Guest', choices: {} };
    const resource = { contributionRef: provider, schemaVersion: 1, value: { guest: 'retry-instance' } };
    const enrolledMachineId = 'enrolled-retry-guest';
    let authenticated = enrolled !== undefined;
    let running = false;
    let machine = ManagedMachineV1Schema.parse({
        id: input.managedId,
        homeId,
        custodianAccountId: accountId,
        launch,
        resource,
        ...(enrolled ? { enrolledMachineId } : {}),
        enrollmentIdentity: { kind: 'existingUser', role: 'personal' },
        allocation: 'bound',
        creationState: 'active',
        desired: 'start',
        desiredWhen: 'now',
        intentRevision: 7,
        retention: { kind: 'until-delete' },
        wakeOnAcceptedMessage: false,
        reviewedFacts: {
            launch,
            provisioner,
            optionStatus: 'current',
            prerequisites: [],
            billing: provisioner.billing,
            retentionCapabilities: provisioner.retention,
            retention: { kind: 'until-delete' },
            wakeOnAcceptedMessage: false,
        },
    });
    const publicKey = Buffer.alloc(32, 7).toString('base64');
    const pairingRequest = {
        kind: 'remote_home_enrollment_pairing_request',
        protocolVersion: 1,
        publicKey,
        homeServerIdentityId: homeId,
        pairing: {
            secretB64Url: Buffer.alloc(32, 9).toString('base64url'),
            createdAtMs: Date.now(),
            expiresAtMs: Date.now() + 240_000,
        },
        supportsTokenOnly: true,
        pairingRequirement: 'v3',
        remoteProfileId: 'managed-home',
    };
    const ceilingsSeen: Array<string | undefined> = [];
    app.get('/v1/account/encryption/currentness', async () => createAccountEncryptionCurrentnessFixture({ mode: 'plain' }));
    app.post('/v1/machines/managed/controller/context', async () => ({ machine, requestId: retainedRequestId }));
    app.post('/v1/machines/managed/controller/enrollment-context', async () => ({ machine }));
    app.post('/v1/machines/managed/controller/current', async () => ({
        machine: authenticated ? { ...machine, enrolledMachineId } : machine,
    }));
    app.post('/v1/machines/managed/controller/report', async () => ({
        machine: authenticated ? { ...machine, enrolledMachineId } : machine,
    }));
    app.post(PluginAvailabilityActionHttpPathsV1['account.plugins.availability.intent.read'], async () => ({
        availabilityCursor: 1,
        hostingCapability: { enabled: true, maxArtifactBytes: 1024, maxAccountBytes: 2048 },
        intent: {
            pluginId: provider.pluginId,
            desiredVersion: '1.0.0',
            enabled: true,
            offlineUiHosting: 'enabled',
            writableCollections: [],
            revision: 'intent-1',
        },
        release: {
            ref: { pluginId: provider.pluginId, version: '1.0.0' },
            archiveDigestSha256: `sha256:${'a'.repeat(64)}`,
            normalizedManifest: manifest,
            collectionContracts: [],
            uiSlots: [],
            packageAssetArchive: { archiveDigestSha256: `sha256:${'b'.repeat(64)}`, resources: [] },
        },
        uiArtifacts: [],
        packageAssets: [],
    }));
    app.post('/v1/auth/response', async (request, reply) => {
        const rawCeiling = request.headers[AUTHORITY_CEILING_HEADER_V1];
        const ceiling = typeof rawCeiling === 'string' ? rawCeiling : undefined;
        ceilingsSeen.push(ceiling);
        if (ceiling === 'account_automation') {
            return reply.code(403).send({ error: 'present_user_required' });
        }
        authenticated = true;
        machine = { ...machine, enrolledMachineId };
        return {};
    });
    const restoreAxios = installAxiosFastifyAdapter({ app, origin: serverHttpBaseUrl });
    const temp = await mkdtemp(join(tmpdir(), 'happier-retry-authority-'));
    const payloadRoot = join(temp, 'payload');
    const fetchBoundary = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({
        features: {},
        capabilities: {
            serverIdentity: { serverIdentityId: homeId },
            guestCli: { source: 'home-payload', line: '0.3', channel: 'stable' },
        },
        homeConnectionDescriptor: {
            v: 1,
            homeServerIdentityId: homeId,
            canonicalServerUrl: serverHttpBaseUrl,
            revision: 1,
            endpoints: [{ kind: 'https', url: serverHttpBaseUrl }],
        },
    }));
    const daemonSpy = vi.spyOn(configuration, 'isDaemonProcess', 'get').mockReturnValue(true);
    const runner = getLiveSystemTasksRunnerAdapter();
    const originalStartAdmitted = runner.startAdmitted.bind(runner);
    const startAdmittedSpy = vi.spyOn(runner, 'startAdmitted').mockImplementation((kind, taskKind, observation) =>
        originalStartAdmitted(kind, taskKind, observation ?? {
            started() {},
            prompt(task, request) {
                if (request?.kind === 'auth.approveRemoteProvisioning') {
                    queueMicrotask(() => {
                        void runner.respond({ taskId: task.taskId, answer: { approved: true } });
                    });
                }
            },
        }),
    );
    try {
        await mkdir(payloadRoot);
        await writeFile(join(payloadRoot, 'happier'), '#!/bin/sh\nexit 0\n');
        await writeFile(join(payloadRoot, 'package.json'), JSON.stringify({ version: '0.3.0' }));
        vi.stubEnv('HAPPIER_FIRST_PARTY_REMOTE_CLI_PAYLOAD_ROOT', payloadRoot);
        const admitted = await projectRequesterAccountActionAuthorization({
            authorization,
            serverIdentityId: homeId,
            bootstrap: {
                credentials: requester,
                serverHttpBaseUrl,
                getBoundSessionId: () => actionCaller?.sessionId ?? null,
                attribution: { accountId, serverId, machineId: target.machineId, installationId: authorization.binding.installationId },
                isCurrent: async () => true,
            },
        });
        expect(admitted).not.toBeNull();
        const context: ActionExecutorContext = {
            surface: scenario.surface,
            ...(actionCaller ? { actionCaller } : {}),
            ...(scenario.authority ? { authority: scenario.authority } : {}),
            serverId,
            actionRequestId: requestId,
            runtimeAccountId: accountId,
            externalActionTarget: target,
            externalActionExecutionAuthorization: admitted!,
        };
        const port = createHostReviewedChildPortV1({
            actionId,
            input,
            context,
            plan: { children: roles.map(({ role, action }) => ({ role, action: { pluginId: provider.pluginId, localId: action } })) },
            execute: async body => {
                if (!body || typeof body !== 'object' || !('action' in body) || !('input' in body)
                    || !body.action || typeof body.action !== 'object' || !('localId' in body.action)
                    || !body.input || typeof body.input !== 'object') throw new Error('Expected native Action');
                const { localId } = body.action;
                const role = roles.find(candidate => candidate.action === localId)?.role;
                if (!role) throw new Error('Expected native role');
                if (role === 'bootstrap') return { ok: true, result: { kind: 'native', transport: { contributionRef: provider, schemaVersion: 1 } } };
                if (role === 'inspect') return { ok: true, result: { observedAt: 8, availability: 'present', power: 'running' } };
                if (role === 'putFile') return { ok: true, result: { kind: 'confirmed' } };
                if (role !== 'exec' || !('argv' in body.input) || !Array.isArray(body.input.argv)) throw new Error(`Unexpected native role ${role}`);
                const command = typeof body.input.argv[2] === 'string' ? body.input.argv[2] : '';
                let stdout = `${JSON.stringify({ ok: true, data: {} })}\n`;
                if (command.includes('command -v loginctl')) stdout = 'linger_not_applicable\n';
                else if (command.includes('uname -s')) stdout = `Linux\nx86_64\n${temp}\n`;
                else if (command.includes('managed_guest_cli_absent')) stdout = 'managed_guest_cli_absent\n';
                else if (command.includes('mktemp')) stdout = '/tmp/happier-retry-transfer\n';
                else if (command.includes('version_path')) stdout = 'current=\nprevious=\n';
                else if (/\bauth\b/u.test(command) && /\brequest\b/u.test(command)) stdout = `${JSON.stringify(pairingRequest)}\n`;
                else if (/\bauth\b/u.test(command) && /\bwait\b/u.test(command)) {
                    stdout = `${JSON.stringify({
                        kind: 'remote_home_enrollment_result',
                        protocolVersion: 1,
                        success: authenticated,
                        homeServerIdentityId: homeId,
                        machineId: enrolledMachineId,
                        encryptionType: 'tokenOnly',
                        pairingAuthentication: 'v3',
                        remoteProfileId: 'managed-home',
                    })}\n`;
                } else if (/\bauth\b/u.test(command) && /\bstatus\b/u.test(command)) {
                    const reply = authenticated
                        ? AuthStatusEnvelopeSchema.parse({
                            v: 1,
                            ok: true,
                            kind: 'auth_status',
                            data: {
                                serverId: 'managed-home',
                                authenticated: true,
                                accountId,
                                credentialState: 'valid',
                                encryption: { type: 'none' },
                                machineRegistered: true,
                                machineRegistrationState: 'server-confirmed',
                                accountLabel: null,
                                machineId: enrolledMachineId,
                                host: 'retry-guest',
                                happyHomeDir: `${temp}/.happier`,
                                daemonRunning: running,
                            },
                        })
                        : SessionControlEnvelopeErrorSchema.parse({
                            v: 1,
                            ok: false,
                            kind: 'auth_status',
                            error: { code: 'not_authenticated', credentialState: 'missing' },
                        });
                    stdout = `${JSON.stringify(reply)}\n`;
                } else if ((/\bdaemon\b/u.test(command) && /\bstart\b/u.test(command)) || /\bservice\b/u.test(command)) {
                    running = true;
                    stdout = `${JSON.stringify({ ok: true })}\n`;
                } else if (/\bdaemon\b/u.test(command) && /\bstatus\b/u.test(command)) {
                    stdout = `${JSON.stringify(DoctorSnapshotDaemonStatusSchema.parse({
                        server: {
                            activeServerId: 'managed-home',
                            serverUrl: serverHttpBaseUrl,
                            localServerUrl: null,
                            publicServerUrl: serverHttpBaseUrl,
                            webappUrl: serverHttpBaseUrl,
                            comparableKey: null,
                        },
                        daemon: { running, healthy: running, pid: running ? 42 : null, httpPort: running ? 53288 : null },
                        service: { installed: true, running, autostart: null },
                        auth: {
                            authenticated,
                            credentialState: authenticated ? 'valid' : 'missing',
                            machineRegistered: authenticated,
                            machineRegistrationState: authenticated ? 'server-confirmed' : 'no-local-id',
                            needsAuth: !authenticated,
                            machineId: authenticated ? enrolledMachineId : null,
                            accountId: authenticated ? accountId : null,
                        },
                    }))}\n`;
                }
                return {
                    ok: true,
                    result: {
                        termination: { observed: { kind: 'exit', exitCode: 0 }, requestedBy: { kind: 'none' } },
                        stdoutBase64: Buffer.from(stdout).toString('base64'),
                        stderrBase64: '',
                        stdoutTruncated: false,
                        stderrTruncated: false,
                    },
                };
            },
        });
        const features = createServerUrlServerFeaturesSnapshotStore({ serverUrl: serverHttpBaseUrl, token: requester.token });
        await features.refresh();
        const deps = createAccountServerActionDeps({
            credentials: requester,
            token: requester.token,
            serverId,
            serverIdentityId: homeId,
            serverHttpBaseUrl,
            resolveServerFeaturesSnapshot: features.getSnapshot,
            externalActionMachineRequestPrivateKey: keys.secretKey,
            externalActionMachineInstallationId: authorization.binding.installationId,
        });
        const run = deps.managedMachineAction!({ actionId, input, context: { ...context, hostReviewedChild: port } });
        if (scenario.expectsSuccess) {
            await expect(run).resolves.toEqual({ managedId: machine.id });
            expect(ceilingsSeen).toEqual(enrolled === 'update' ? [] : [undefined]);
            expect(authenticated).toBe(true);
        } else {
            const error = await run.then(() => null, caught => caught);
            expect(error).toMatchObject({ code: 'system_task_failed' });
            expect((error as Error).message).toBe(new PresentUserApprovalRequiredError().message);
            expect(ceilingsSeen).toEqual(['account_automation']);
            expect(authenticated).toBe(false);
        }
    } finally {
        startAdmittedSpy.mockRestore();
        daemonSpy.mockRestore();
        fetchBoundary.mockRestore();
        vi.unstubAllEnvs();
        restoreAxios();
        await app.close();
        await rm(temp, { recursive: true, force: true });
    }
});
