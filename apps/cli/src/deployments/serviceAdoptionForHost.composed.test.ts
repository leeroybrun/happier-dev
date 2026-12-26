import axios from 'axios';
import tweetnacl from 'tweetnacl';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, describe, expect, it, onTestFailed, vi } from 'vitest';
import { z } from 'zod/mini';
import { MachineServiceAdoptResultV1Schema } from '@happier-dev/protocol/local/services/adoptionV1';
import { ActionsSettingsV1Schema, MachineInstallationIdentityV1Schema,
    MachineServicesDiscoveryResultV1Schema, MachineServicesListResultV1Schema, accountSettingsParse,
    type MachineMetadataFieldReadV1, type MachineMetadataFieldPortV1 } from '@happier-dev/protocol';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { DeploymentBindingsSetStorageInputV1Schema } from '@happier-dev/protocol/deployments/deploymentStorageInputsV1';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { ArtifactHttpReadV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import type { MachineSecretGrantV1 } from '@happier-dev/protocol/deployments/machineSecretGrantV1';
import { createDeploymentEnvironmentDetailV1 } from '@happier-dev/deployments/testing/v1';
import { DeploymentEnvironmentContentV1Schema } from '@happier-dev/deployments/contracts/v1';
import { createAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { createMachineServicesRuntime } from '@/daemon/local/services/launch/machineServices';
import * as installationStore from '@/daemon/identity/store';
import { createHostActionOperationRuntime } from '@/daemon/actionOperations/createHostActionOperationRuntime';
import { createUnavailableActionTransportDeps } from '@/testkit/actionTransportDeps';
import { createAccountSealCurrentnessFixture } from '@/testkit/backends/sessionFixtures';
import { artifactReadResponse } from '@/testkit/http/artifactHome';
import { readArtifactMutationKind, readCarrierMutation } from '@/api/artifacts/accountArtifactStore.testkit';
import { createCredentialedAccountArtifactStore } from '@/api/artifacts/accountArtifactStore';
import type { StoredCredentials } from '@/persistence';
import { createInvocationSavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import type { RpcActionExecutorContext } from '@/rpc/handlers/_actionDispatchAdapter';
import { createDaemonDeploymentActionDeps } from './createDaemonDeploymentActionDeps';
import { normalizeStoredComposeDefinitionInput } from '@/workspaces/projectSetup/nativeComposeSource';
import { createPrepareEnvironmentContentForHost } from './prepareEnvironmentContentForHost';
import { createDeploymentSourceMaterializationPort } from './targets/ownServer/exactCommitRelease';
import { readDeploymentTargetLinkArtifactV1 } from '@happier-dev/protocol/deployments/deploymentTargetLinkContentV1';
import { createScmBackendRegistry } from '@/scm/registry';
import { createNativeComposeLifecycle } from '@/daemon/local/services/launch/nativeComposeLifecycle';
import { createStablePluginExecService } from '@/plugins/runtime/invocation/services/exec';
import { createDeploymentExecEnvPortForHost } from '@/deployments/secrets/deploymentExecEnvPort';
import { prepareEnvironmentSecretBindingsForLaunch } from './secrets/prepareEnvironmentSecretBindingsForLaunch';
import { machineSecretGrantTestKeys, publishedMachineInstallationRow, readMachineSecretGrantTestSeedForIdentity } from '@/deployments/secrets/machineSecretGrant.testkit';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('watched Compose adoption through the Action host', () => {
    it.skipIf(process.platform === 'win32').each([
        { mode: 'plain', bindingFailure: 'before' }, { mode: 'plain', bindingFailure: 'after' },
        { mode: 'e2ee', bindingFailure: 'before' }, { mode: 'e2ee', bindingFailure: 'after' },
        { mode: 'plain', bindingFailure: 'create' }, { mode: 'e2ee', bindingFailure: 'create' },
        { mode: 'plain', bindingFailure: 'bindings' }, { mode: 'e2ee', bindingFailure: 'bindings' },
        { mode: 'plain', bindingFailure: 'read' }, { mode: 'e2ee', bindingFailure: 'read' },
    ] as const)('reviews value-free input and settles $mode adoption failure $bindingFailure without changing native custody', async ({ mode, bindingFailure }) => {
        const distinctBindings = [
            { purpose: 'variable', name: 'web_K', phase: 'runtime', source: { kind: 'value', value: 'approved-web-value' } },
            { purpose: 'variable', name: 'worker_K', phase: 'runtime', source: { kind: 'value', value: 'approved-worker-value' } },
        ];
        let phase = 'fixture';
        const requests: string[] = [];
        onTestFailed(() => { console.error(`Compose adoption failed during ${phase}; HTTP ${requests.join(', ')}`); });
        const root = await mkdtemp(join(tmpdir(), 'happier-adopt-action-'));
        const callsPath = join(root, 'calls.jsonl');
        const composePath = join(root, 'compose.json');
        const dockerPath = join(root, 'docker');
        const ids = ['a'.repeat(64), 'b'.repeat(64)];
        const model = { name: 'existing-production', services: { web: { image: 'example/web:1',
            command: 'connect https://${PASSWORD:-default-private}@example',
            environment: { ODD: 'literal-private', INHERITED: null, K: 'native-web-private' }, env_file: ['private.env'],
            volumes: [{ type: 'bind', source: join(root, 'data'), target: '/data' }] },
            worker: { image: 'example/worker:1', profiles: ['jobs'], env_file: ['worker.env'] } }, volumes: { state: { name: 'existing-production_state' } } };
        await writeFile(composePath, JSON.stringify(model));
        await writeFile(join(root, 'worker.env'), 'K=native-worker-private\n');
        // Only the external Docker process is replaced. Installed plugin admission,
        // capture, Compose normalization, Action policy/children and P42 stay real.
        await writeFile(dockerPath, `#!${process.execPath}
const fs=require('node:fs'),args=process.argv.slice(2),ids=${JSON.stringify(ids)};
fs.appendFileSync(${JSON.stringify(callsPath)},JSON.stringify({args,profiles:process.env.COMPOSE_PROFILES})+'\\n');
if(args.includes('info'))process.stdout.write(args.includes('{{.ID}}')?'engine-a':JSON.stringify({ID:'engine-a',OSType:'linux',Architecture:'x86_64'}));
else if(args[0]==='ps')process.stdout.write(ids.join('\\n'));
else if(args[0]==='inspect')process.stdout.write(JSON.stringify(ids.map((Id,i)=>({Id,Image:'sha256:'+'c'.repeat(64),Config:{Labels:{'com.docker.compose.project':'existing-production','com.docker.compose.service':i?'worker':'web','com.docker.compose.oneoff':'False','com.docker.compose.project.working_dir':${JSON.stringify(root)},'com.docker.compose.project.config_files':${JSON.stringify(composePath)}}},State:{Status:'running'},Mounts:[],NetworkSettings:{Ports:{}}}))));
else if(args.includes('config')){if(process.env.COMPOSE_PROFILES!=='')process.exit(22);process.stdout.write(JSON.stringify(args.includes('--variables')?{PASSWORD:{Name:'PASSWORD',Required:false,DefaultValue:'default-private'}}:args.includes('--no-env-resolution')?${JSON.stringify(model)}:{services:{web:{environment:{ODD:'literal-private',INHERITED:null,UNUSUAL:'envfile-private'}},worker:{environment:{K:'native-worker-private'}}}}));}
else process.exit(23);
`, { mode: 0o700 });
        vi.stubEnv('PATH', `${root}${delimiter}${process.env.PATH ?? ''}`);
        // A real Docker executable does not load Node's source bootstrap hooks.
        vi.stubEnv('NODE_OPTIONS', '');
        const target = { serverId: 'home', machineId: 'machine-a' };
        const adapter = { pluginId: 'happier.machine.services', localId: 'compose' };
        const keyPair = tweetnacl.sign.keyPair();
        vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue(MachineInstallationIdentityV1Schema.parse({
            version: 1, installationId: 'installation-a', createdAt: 1,
            publicKey: Buffer.from(keyPair.publicKey).toString('base64url'), privateKey: Buffer.from(keyPair.secretKey).toString('base64url') }));
        vi.spyOn(installationStore, 'readOrCreateInstallationXWingSeed').mockImplementation(readMachineSecretGrantTestSeedForIdentity);
        const context: RpcActionExecutorContext = { authority: 'present_user', surface: 'cli', serverId: 'home',
            serverIdentityId: 'home', runtimeAccountId: 'owner', signal: new AbortController().signal,
            interactivePresentation: 'unavailable', actionCaller: { kind: 'host' },
            actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: {
                'machines.services.adopt': ['cli'], 'deployments.environments.create': ['cli'], 'deployments.bindings.set': ['cli'] } }),
            machineAdmission: { actorAccountId: 'owner', custodianAccountId: 'owner', machineId: 'machine-a',
                installationId: 'installation-a', role: 'manage', encryptionMode: mode }, verifyMachineAdmissionCurrent: async () => true };
        let metadata: MachineMetadataFieldReadV1 = { status: 'ready', metadataVersion: 1, metadata: { displayName: 'Original' } };
        const port: MachineMetadataFieldPortV1 = { read: async () => metadata, compareAndSwap: async input => {
            if (metadata.status !== 'ready') return metadata;
            if (metadata.metadataVersion !== input.expectedMetadataVersion) return { ...metadata, status: 'conflict' };
            metadata = { status: 'ready', metadataVersion: metadata.metadataVersion + 1, metadata: input.metadata };
            return { ...metadata, status: 'applied' };
        } };
        const runtime = createMachineServicesRuntime({ target, readMetadata: () => metadata, captureMetadataPort: () => port });
        let fixture: Awaited<ReturnType<typeof createAdmittedPluginRuntimeFixture>> | undefined;
        try {
            fixture = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
                runtimeOptions: { pluginIds: ['happier.machine.services'] } });
            phase = 'discovery';
            const discovered = MachineServicesDiscoveryResultV1Schema.parse(await runtime.execute({
                actionId: 'machines.services.discovery', input: { ...target, adapter }, context }));
            if (discovered.kind !== 'snapshot' || discovered.candidates.length !== 1) throw new Error('Expected native project');
            const candidate = discovered.candidates[0]!;
            phase = 'watch';
            expect(await runtime.execute({ actionId: 'machines.services.watch', context, input: { ...target,
                candidateId: candidate.candidateId, expectedRevision: candidate.revision, lifecyclePurpose: 'deployment' } }))
                .toMatchObject({ kind: 'applied' });
            const listed = MachineServicesListResultV1Schema.parse(await runtime.execute({ actionId: 'machines.services.list', input: target, context }));
            if (listed.kind !== 'snapshot') throw new Error('Expected watch');
            const watched = fixture.registry.projectManagedServices.listMachineServices()[0]!;
            const originalMetadata = structuredClone(metadata);
            const machineKey = new Uint8Array(32).fill(47);
            const credentials: StoredCredentials = { token: `header.${Buffer.from(JSON.stringify({ sub: 'owner' })).toString('base64url')}.signature`,
                encryption: mode === 'plain' ? null : {
                    type: 'dataKey', machineKey,
                    publicKey: tweetnacl.box.keyPair.fromSecretKey(machineKey).publicKey,
                    contentRoot: deriveAccountContentRootV2(machineKey),
                } };
            const serverHttpBaseUrl = 'https://adoption.test';
            const serverIdentityId = 'srv_adoption_test';
            const currentness = await createAccountSealCurrentnessFixture(credentials, serverIdentityId);
            vi.stubGlobal('fetch', vi.fn<typeof fetch>(async input => {
                const url = new URL(String(input));
                requests.push(`fetch ${url.pathname}`);
                if (url.origin === serverHttpBaseUrl && (url.pathname === '/v1/features' || url.pathname === '/v1/features/authenticated')) {
                    return Response.json({ features: {}, capabilities: { serverIdentity: { serverIdentityId } } });
                }
                throw new Error(`Unexpected Home fetch ${url.pathname}`);
            }));
            const operation = runWithServerHttpBaseUrl(serverHttpBaseUrl, () => createInvocationSavedSecretOperationContextV1({
                credentials, serverHttpBaseUrl, isCurrent: async () => true,
                snapshot: { source: 'network', settings: accountSettingsParse({}), settingsVersion: 1, loadedAtMs: 1,
                    scopeKey: resolveAccountSettingsScopeKey(credentials), settingsSecretsReadKeys: [] } }));
            const documents = new Map<string, { id: string } & Record<string, unknown>>();
            const environment = createDeploymentEnvironmentDetailV1();
            environment.environment.id = 'adopted-environment';
            environment.environment.projectSourceId = 'source';
            environment.environment.owner = { kind: 'account', accountId: 'owner' };
            let creates = 0;
            let loseBindingResponse = true;
            let refuseNativeLookup = false;
            const writes: string[] = [];
            let grants: readonly MachineSecretGrantV1[] = [];
            vi.spyOn(axios, 'get').mockImplementation(async url => {
                const path = new URL(String(url)).pathname;
                requests.push(`GET ${path}`);
                if (path === '/v1/account/encryption') return { status: 200, data: { mode, updatedAt: 0 } };
                if (path === '/v1/account/encryption/currentness') return { status: 200, data: currentness };
                const row = documents.get(decodeURIComponent(path.split('/').at(-1)!));
                if (row) return { status: 200, data: row };
                throw new Error(`Unexpected HTTP read ${path}`);
            });
            vi.spyOn(axios, 'post').mockImplementation(async (url, value) => {
                requests.push(`POST ${new URL(String(url)).pathname}`);
                if (url === `${serverHttpBaseUrl}/v1/artifacts/read`) {
                    return artifactReadResponse(value, id => documents.get(id) ?? null);
                }
                if (url === `${serverHttpBaseUrl}/v1/machines/read-batch`) return { status: 200, data: { results: [{
                    machineId: 'machine-a', status: 'found', machine: publishedMachineInstallationRow({
                        installation: { machineId: 'machine-a', installationId: 'installation-a',
                            ...(await machineSecretGrantTestKeys(keyPair.secretKey)).wire },
                        owner: { accountId: 'owner', displayName: 'Owner' },
                        boundBy: { homeId: serverIdentityId, accountId: 'owner', contentRoot: deriveAccountContentRootV2(machineKey) } }) }] } };
                expect(url).toBe(`${serverHttpBaseUrl}/v1/artifacts`);
                const mutation = readCarrierMutation(value); const id = String(mutation.id);
                const { kind, kindHint } = readArtifactMutationKind(value, mutation);
                // Home projects stored fields into the read DTO and omits write-only recipient inputs.
                documents.set(id, z.object(ArtifactHttpReadV1Schema.shape).parse({
                    ...mutation, kind, kindHint, id, ownerAccountId: 'owner', access: 'owner', publicAudience: 'none',
                    encryptionMode: mode, headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
                }));
                return { status: 200, data: { id, headerVersion: 1, bodyVersion: 1 } };
            });
            vi.spyOn(axios, 'request').mockImplementation(async request => {
                const path = new URL(String(request.url)).pathname;
                requests.push(`${request.method} ${path}`);
                if (request.method === 'GET' && path === '/v1/projects/sources/source') return { status: 200, data: { ok: true,
                    canManage: true, source: { id: 'source', revision: 1, name: 'Existing source', owner: { kind: 'account', accountId: 'owner' },
                        audience: [], createdByAccountId: 'owner' } } };
                if (request.method === 'GET' && path === '/v1/projects/source/deployment-defaults') return { status: 200,
                    data: { ok: true, projectSourceId: 'source', sourceRevision: 1, revision: 0, content: null } };
                if (request.method === 'GET' && path === '/v1/deployments/environments/adopted-environment' && bindingFailure === 'read') return { status: 401,
                    data: { error: 'invalid_token', authorizationRefusal: 'verification_purpose' } };
                if (request.method === 'GET' && path === '/v1/deployments/environments/adopted-environment') return { status: 200,
                    data: { ok: true, environment: environment.environment, targetLinks: environment.targetLinks.map(row => row.targetLink) } };
                if (request.method === 'POST' && path === '/v1/deployments/targets/list' && refuseNativeLookup) return { status: 401,
                    data: { error: 'invalid_token', authorizationRefusal: 'verification_purpose' } };
                if (request.method === 'POST' && path === '/v1/deployments/targets/list') return { status: 200, data: { ok: true,
                    items: creates ? [{ environment: environment.environment, targetLink: environment.targetLinks[0]!.targetLink }] : [],
                    nextCursor: null, coverage: 'complete' } };
                if (request.method === 'POST' && path === '/v1/deployments/environments') {
                    if (bindingFailure === 'create') return { status: 503,
                        data: { error: 'database_transaction_conflict_exhausted', statusCode: 503 } };
                    creates++; writes.push(path);
                    const input = request.data as { contentArtifactId: string; firstTargetLink: {
                        contentArtifactId: string; contentHeaderVersion: number; contentBodyVersion: number;
                    } };
                    environment.environment.contentArtifactId = input.contentArtifactId;
                    environment.environment.runtimeTargetLinkId = 'native-target';
                    environment.environment.revision = 1;
                    environment.environment.buildMachineId = 'machine-a';
                    const link = environment.targetLinks[0]!.targetLink;
                    link.id = 'native-target'; link.environmentId = environment.environment.id;
                    link.contentArtifactId = input.firstTargetLink.contentArtifactId;
                    link.contentHeaderVersion = input.firstTargetLink.contentHeaderVersion;
                    link.contentBodyVersion = input.firstTargetLink.contentBodyVersion;
                    return { status: 200, data: { ok: true, environmentId: environment.environment.id, revision: 1 } };
                }
                if (request.method === 'POST' && path.endsWith('/secret-launch-admission')) {
                    const installation = { machineId: 'machine-a', installationId: 'installation-a',
                        publicKey: Buffer.from(keyPair.publicKey).toString('base64url'),
                        xWingPublicKey: (await machineSecretGrantTestKeys(keyPair.secretKey)).wire.xWingPublicKey };
                    return { status: 200, data: { ok: true, grants,
                        bindingPreparation: { runtimeInstallations: [installation], buildInstallation: installation } } };
                }
                if (request.method === 'POST' && path === '/v1/deployments/environments/adopted-environment/bindings') {
                    if (bindingFailure === 'bindings') return { status: 503,
                        data: { error: 'database_transaction_conflict_exhausted', statusCode: 503 } };
                    if (loseBindingResponse && bindingFailure === 'before') {
                        loseBindingResponse = false;
                        throw new Error('Binding transport failed before application');
                    }
                    writes.push(path);
                    const input = DeploymentBindingsSetStorageInputV1Schema.parse(request.data);
                    grants = input.grants;
                    environment.environment.contentArtifactId = input.contentArtifactId;
                    environment.environment.contentHeaderVersion = input.contentHeaderVersion;
                    environment.environment.contentBodyVersion = input.contentBodyVersion;
                    environment.environment.revision++;
                    // HTTP applied the canonical bindings CAS, then lost its reply.
                    // Retry must inspect the retained records under the same Action key.
                    if (loseBindingResponse) { loseBindingResponse = false; throw new Error('Lost binding acknowledgement'); }
                    return { status: 200, data: { ok: true, environmentId: environment.environment.id, revision: environment.environment.revision } };
                }
                throw new Error(`Unexpected HTTP ${request.method} ${path}`);
            });
            const operations = createHostActionOperationRuntime({ serverId: 'home', machineId: 'machine-a', resolveAccountId: async () => 'owner' });
            const deps = createDaemonDeploymentActionDeps({ credentials, ...target, serverHttpBaseUrl, savedSecretOperationContext: operation,
                resolveRequesterIdentity: async () => ({ kind: 'unknown', reason: 'requester_authority_unavailable' } as const),
                runActionOperation: operations.runActionOperation,
                readOperation: async operationId => operations.store.get({ accountId: 'owner', machineId: 'machine-a' }, operationId),
                acquirePluginRuntimeRegistryLease: async () => {
                    const lease = pluginReloadController.tryAcquireRuntimeRegistry();
                    if (!lease) throw new Error('Expected active installed runtime');
                    return lease;
                }, runtime: { async acquire() { throw new Error('Adoption cannot acquire native deploy custody'); } } });
            const executor = createActionExecutor({ ...createUnavailableActionTransportDeps(), ...deps, runActionOperation: operations.runActionOperation });
            const base = { ...target, serviceId: watched.serviceId, expectedGeneration: watched.instanceId, profiles: [], requestKey: 'adopt-once' };
            phase = 'review';
            expect(await executor.execute('machines.services.adopt', { ...target, serviceId: watched.serviceId,
                expectedGeneration: watched.instanceId, requestKey: 'missing-profiles', mode: 'review' }, context))
                .toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
            const reviewedResult = await executor.execute('machines.services.adopt', { ...base, mode: 'review' }, context);
            expect(reviewedResult).toMatchObject({ ok: true, result: { kind: 'review', originalProfiles: 'unknown', profiles: [] } });
            if (!reviewedResult.ok) throw new Error('Expected adoption review');
            const review = MachineServiceAdoptResultV1Schema.parse(reviewedResult.result);
            if (review.kind !== 'review') throw new Error('Expected review');
            const containsNativeValues = (output: unknown) => /default-private|literal-private|envfile-private|native-(?:web|worker)-private/u.test(JSON.stringify(output));
            expect(containsNativeValues(review)).toBe(false);
            expect(review.document).not.toContain('env_file');
            const capturedMount = { type: 'bind', source: join(root, 'data'), target: '/data' };
            expect(JSON.parse(review.document).services.web.volumes).toContainEqual(capturedMount);
            await expect(normalizeStoredComposeDefinitionInput({ from: 'compose', document: review.document,
                profiles: review.profiles, services: review.services })).rejects.toMatchObject({ code: 'needs_repository' });
            expect(documents.size).toBe(0);
            const apply = { ...base, mode: 'apply', reviewedDigest: review.reviewedDigest, bindingsConfirmed: true,
                destination: { projectSourceId: 'source', name: 'Adopted', protection: 'nonProduction', purpose: 'standard', deployerMode: 'managers' },
                bindings: [
                    ...review.variables.filter(row => !['K', 'web_K', 'worker_K'].includes(row.name)).map(row => ({
                        purpose: 'variable', name: row.name, phase: row.phase, source: { kind: 'value', value: 'confirmed-public' },
                    })),
                    ...distinctBindings,
                ] };
            phase = 'protected adoption approval';
            const approvals: unknown[] = [];
            const reviewExecutor = createActionExecutor({ ...createUnavailableActionTransportDeps(), ...deps,
                approvalsCreate: async ({ request }) => { approvals.push(request); return { artifactId: 'adoption-review' }; } });
            const queued = await reviewExecutor.execute('machines.services.adopt', { ...apply, requestKey: 'approval-preview' }, {
                ...context, surface: 'agent', authority: 'account_automation', interactivePresentation: undefined,
                actionRequestId: 'adoption-preview-request',
                actionsSettings: ActionsSettingsV1Schema.parse({ v: 1 }),
            });
            expect(queued, JSON.stringify(queued)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
            phase = 'distinct service binding admission';
            const collapsed = await executor.execute('machines.services.adopt', { ...apply, requestKey: 'collapsed-binding',
                bindings: [
                    ...apply.bindings.filter(binding => !distinctBindings.includes(binding)),
                    { ...distinctBindings[0], name: 'K' },
                ],
            }, { ...context, surface: 'agent', authority: 'account_automation', interactivePresentation: undefined,
                actionRequestId: 'collapsed-binding-request', actionsSettings: ActionsSettingsV1Schema.parse({ v: 1 }) });
            expect(collapsed).toMatchObject({ ok: false, errorCode: 'secret_binding_required' });
            expect(review.variables.map(row => row.name)).toEqual(['INHERITED', 'ODD', 'PASSWORD', 'UNUSUAL', 'web_K', 'worker_K']);
            expect(JSON.parse(review.document).services).toMatchObject({
                web: { environment: { K: '${web_K:?required}' } },
                worker: { environment: { K: '${worker_K:?required}' } },
            });
            expect(approvals).toMatchObject([{ preview: { hostReviewedContent: review } }]);
            expect(containsNativeValues(approvals)).toBe(false);
            expect(creates).toBe(0);
            phase = 'binding refusal';
            expect(await executor.execute('machines.services.adopt', { ...apply, bindings: [] }, context))
                .toMatchObject({ ok: false, errorCode: 'secret_binding_required' });
            expect(await executor.execute('machines.services.adopt', { ...apply, bindingsConfirmed: false }, context))
                .toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
            expect(creates).toBe(0);
            phase = 'Home refuses the native lookup';
            refuseNativeLookup = true;
            // A refusal body is Home's typed authorization result, never a list-schema parse failure.
            expect(await executor.execute('machines.services.adopt', { ...apply, requestKey: 'refused-lookup' }, context))
                .toMatchObject({ ok: false, errorCode: 'action_home_signed_out' });
            refuseNativeLookup = false;
            expect(creates).toBe(0);
            phase = 'apply and lost binding response';
            const composeCalls = async () => (await readFile(callsPath, 'utf8')).trim().split('\n')
                .map(line => JSON.parse(line) as { args: string[] }).filter(call => call.args.includes('config')).length;
            const beforeApply = await composeCalls();
            if (bindingFailure === 'create' || bindingFailure === 'bindings' || bindingFailure === 'read') {
                phase = `definite ${bindingFailure} refusal`;
                expect(await executor.execute('machines.services.adopt', apply, context))
                    .toMatchObject(bindingFailure === 'read' ? { ok: false, errorCode: 'action_home_signed_out' } : {
                        ok: false, errorCode: 'database_transaction_conflict_exhausted', effectAttempted: false,
                        details: { requiredFact: 'transaction_commit' },
                        failureCause: { phase: 'home.database.transaction', httpStatus: 503 },
                    });
                expect(creates).toBe(bindingFailure === 'create' ? 0 : 1);
                expect(writes).toEqual(bindingFailure === 'create' ? [] : ['/v1/deployments/environments']);
                expect(metadata).toEqual(originalMetadata);
                return;
            }
            const firstApply = await executor.execute('machines.services.adopt', apply, context);
            expect(firstApply, firstApply.ok ? undefined : JSON.stringify({
                errorCode: firstApply.errorCode, failureCause: firstApply.failureCause,
            })).toMatchObject({ ok: true,
                result: { kind: 'partial', environmentId: 'adopted-environment', targetLinkId: 'native-target', errorCode: 'outcome_unknown' } });
            expect(await composeCalls() - beforeApply).toBe(3);
            if (!firstApply.ok) throw new Error('Expected partial adoption');
            const partial = MachineServiceAdoptResultV1Schema.parse(firstApply.result);
            if (partial.kind !== 'partial') throw new Error('Expected partial adoption');
            phase = 'direct prepared Create does not carry native source admission';
            const prepare = createPrepareEnvironmentContentForHost({ credentials, serverHttpBaseUrl,
                resolveRequestHeaders: async () => ({ authorization: `Bearer ${credentials.token}` }) });
            await expect(prepare({ actionId: 'deployments.environments.create', input: partial.preparedCreate, context }))
                .resolves.toMatchObject({ ok: false, errorCode: 'needs_repository' });
            phase = 'same request continuation';
            const result = await executor.execute('machines.services.adopt', apply, context);
            expect(result).toMatchObject({ ok: true, result: { kind: 'adopted', environmentId: 'adopted-environment', projectSourceId: 'source', targetLinkId: 'native-target' } });
            expect(await executor.execute('machines.services.adopt', apply, context)).toEqual(result);
            phase = 'new request existing native link';
            expect(await executor.execute('machines.services.adopt', { ...apply, requestKey: 'adopt-existing' }, context)).toEqual(result);
            phase = 'protected stored content';
            const store = createCredentialedAccountArtifactStore(credentials);
            const environmentArtifact = await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => store.read(environment.environment.contentArtifactId,
                { prepareRecipients: false, includeSharedAudience: false }));
            if (!environmentArtifact || typeof environmentArtifact.body !== 'string') throw new Error('Expected opened Environment content');
            const content = DeploymentEnvironmentContentV1Schema.parse(JSON.parse(environmentArtifact.body));
            expect(content.definition).toMatchObject({ kind: 'stored', contentRevision: 1, profiles: [] });
            if (content.definition.kind !== 'stored') throw new Error('Expected stored Compose definition');
            expect(JSON.parse(content.definition.document).services).toMatchObject({
                web: { environment: { K: '${web_K:?required}' }, volumes: [capturedMount] },
                worker: { environment: { K: '${worker_K:?required}' } },
            });
            // The bindings writer owns persisted addresses; the reviewed values
            // survive unchanged, and the strict content schema requires each UUID.
            expect(content.bindings).toEqual(apply.bindings.map(binding => ({ ...binding, grantRef: expect.any(String) })));
            const launch = await prepareEnvironmentSecretBindingsForLaunch({
                environmentId: environment.environment.id, machineId: target.machineId, installationId: 'installation-a',
                installationXWingSeed: (await machineSecretGrantTestKeys(keyPair.secretKey.subarray(0, 32))).xWingSeed, phase: 'runtime',
                bindings: content.bindings, grants, assertCurrent: async () => {},
            });
            try {
                expect(launch.env).toMatchObject({ web_K: 'approved-web-value', worker_K: 'approved-worker-value' });
                expect(launch.env).not.toHaveProperty('K');
            } finally { launch.dispose(); }
            const originId = environment.targetLinks[0]!.targetLink.contentArtifactId;
            const originArtifact = await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => store.read(originId,
                { prepareRecipients: false, includeSharedAudience: false }));
            if (!originArtifact || typeof originArtifact.body !== 'string') throw new Error('Expected opened native origin');
            expect(JSON.parse(originArtifact.body)).toMatchObject({ nativeOrigin: { projectName: 'existing-production', dockerEndpoint: 'engine-a',
                workingDirectory: root, capture: { installationId: 'installation-a' } } });
            const origin = readDeploymentTargetLinkArtifactV1(environment.targetLinks[0]!.targetLink, originArtifact);
            if (!origin.ok || !origin.content.nativeOrigin) throw new Error('Expected the target link to admit its captured origin');
            phase = 'materialize and render admitted stored definition';
            const nativeOrigin = origin.content.nativeOrigin;
            const definition = content.definition;
            const materialize = (installationId: string, selectedDefinition = definition, deploymentId = 'test-deploy') =>
                createDeploymentSourceMaterializationPort({
                    registry: createScmBackendRegistry([]), async admit() {
                        return { environmentId: environment.environment.id, environmentInstanceId: 'adopted-instance', deploymentId,
                            machineId: target.machineId, installationId, definition: selectedDefinition, nativeOrigin,
                            deploymentRoot: join(root, 'deployments'), artifactDirectory: join(root, 'release-artifacts'), async assertCurrent() {} };
                    },
                }).materialize({ environmentId: environment.environment.id, deploymentId });
            await expect(materialize('another-installation')).rejects.toMatchObject({ code: 'needs_repository' });
            const release = await materialize('installation-a');
            try {
                const materialized = JSON.parse(await readFile(join(release.rootPath, 'compose.yaml'), 'utf8'));
                expect(materialized.services.web.volumes).toContainEqual(capturedMount);
                const signal = new AbortController().signal;
                const exec = createStablePluginExecService({ signal, isOccurrenceCurrent: () => true,
                    systemTools: { async resolve(request) {
                        return { grantId: 'docker-fixture', toolId: request.toolId, displayName: 'Docker fixture', source: 'system',
                            executablePath: dockerPath, launch: { kind: 'binary', executablePath: dockerPath } };
                    } },
                    resolveExecutable: async () => ({ command: dockerPath }), resolvePath: async () => release.rootPath });
                const envPort = createDeploymentExecEnvPortForHost({ source: release, phase: 'runtime', signal, isCurrent: () => true,
                    async prepare() { return { env: {}, secretValues: [], refs: [], async recheck() {}, dispose() {} }; } });
                let observedSource = join(root, 'uncaptured-data');
                const project = createNativeComposeLifecycle({ kind: 'environmentProject', exec, envPort, source: release, sourceKind: 'stored',
                    physicalProjectName: nativeOrigin.projectName, expectedEngineId: nativeOrigin.dockerEndpoint,
                    files: ['compose.yaml'], services: ['web'], images: [], async settleNative() {}, io: {
                        async resolveTool() { return { executablePath: dockerPath, version: '2.40.3' }; },
                        async run(request) {
                            const { args } = request;
                            if (args.includes('version')) return { exitCode: 0, stdout: args.includes('compose') ? '2.40.3' : 'linux/amd64' };
                            if (args.includes('info')) return { exitCode: 0, stdout: args.includes('{{.ID}}') ? 'engine-a' : JSON.stringify({ ID: 'engine-a' }) };
                            if (args.includes('config')) return { exitCode: 0, stdout: JSON.stringify(args.includes('--variables') ? {} : materialized) };
                            if (args.includes('ps')) return { exitCode: 0, stdout: ids[0]! };
                            if (args.includes('inspect')) return { exitCode: 0, stdout: JSON.stringify([{ Id: ids[0], RestartCount: 0,
                                Config: { Labels: { 'com.docker.compose.project': 'existing-production', 'com.docker.compose.service': 'web' } },
                                Mounts: [{ Type: 'bind', Source: observedSource, Destination: '/data', RW: true }],
                            }]) };
                            throw new Error('Review must not change native state');
                        },
                    } });
                try {
                    await expect(project.render()).rejects.toMatchObject({ code: 'needs_repository' });
                    observedSource = capturedMount.source;
                    await expect(project.render()).resolves.toMatchObject({ basis: { physicalProjectName: 'existing-production',
                        nativeGeneration: [{ id: ids[0], restartCount: 0 }] } });
                } finally { await project.dispose(); }
            } finally { await release.abort(); }
            phase = 'materialize the edited stored definition under the retained target link';
            const editedDocument = JSON.stringify({ services: { web: { image: 'alpine:3.20',
                volumes: [{ type: 'bind', source: './files/data', target: '/data' }] } } });
            const editedDefinition = await normalizeStoredComposeDefinitionInput({ from: 'compose', document: editedDocument,
                profiles: [], services: ['web'], publicFiles: [{ path: 'files/data/marker', content: 'edited stored data' }] });
            const editedRelease = await materialize('installation-a', { ...editedDefinition, contentRevision: definition.contentRevision + 1 }, 'test-edited');
            try {
                expect(await readFile(join(editedRelease.rootPath, 'files/data/marker'), 'utf8')).toBe('edited stored data');
            } finally { await editedRelease.abort(); }
            expect(documents.get(originId)).toMatchObject({ encryptionMode: mode });
            if (mode === 'e2ee') expect(JSON.stringify(documents.get(originId))).not.toContain('existing-production');
            expect(creates).toBe(1);
            expect(writes).toEqual(['/v1/deployments/environments', '/v1/deployments/environments/adopted-environment/bindings']);
            expect(metadata).toEqual(originalMetadata);
            expect(await runtime.execute({ actionId: 'machines.services.list', input: target, context }))
                .toMatchObject({ kind: 'snapshot', services: [{ authority: 'machine' }] });
            const calls = (await readFile(callsPath, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as { args: string[]; profiles?: string });
            expect(calls.filter(call => call.args.some(arg => ['start', 'stop', 'restart', 'up', 'down', 'run', 'build', 'pull'].includes(arg)))).toEqual([]);
            expect(calls.some(call => call.args.includes('--no-interpolate') && call.args.includes('--no-env-resolution') && call.profiles === '')).toBe(true);
        } finally { await runtime.dispose(); await fixture?.dispose(); await rm(root, { recursive: true, force: true }); }
    });
});
