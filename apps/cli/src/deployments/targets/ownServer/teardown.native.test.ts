import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { delimiter, join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { expect, it, vi } from 'vitest';
import { nativeCaddyImage } from '@happier-dev/cli-common/machineSetup';
import { DeploymentOwnServerContentV1Schema } from '@happier-dev/deployments/contracts/v1';
import { createDeploymentEnvironmentDetailV1, createDeploymentReceiptDetailV1 } from '@happier-dev/deployments/testing/v1';
import { HomeConnectionDescriptorV1Schema } from '@happier-dev/protocol/auth/accountDirectory';
import { createEmptyMachineSetupDesiredV1, DeploymentChildRpcV1Schema, type DeploymentChildRpcV1, type ActionExecutorContext } from '@happier-dev/protocol';
import { resolveOwnServerDeploymentIdentityForHost } from './paths';
import { resolveOwnServerImageArchivePathForHost } from './releaseProvenance';
import { resolveNativeComposeDeploymentImageReferences } from '@/daemon/local/services/launch/nativeComposeImageIdentity';
import { resolveNativeComposeCandidateProjectName } from '@/daemon/local/services/launch/nativeComposeLifecycle';
import { configuration } from '@/configuration';
import * as persistence from '@/persistence';
import * as installationStore from '@/daemon/identity/store';
import { createOwnServerDeploymentRuntimeForHost } from './ownServerDeploymentHostRuntime';
import type { OwnServerDeploymentTargetHostInput } from './ownServerDeploymentTarget';
import type { DomainNativeSetupForHost } from './ownServerDomainNative';
import { createOwnServerDockerBoundary } from './ownServerDeployment.testkit';
import { createOwnServerTeardownForHost } from './teardown';
import type { DeploymentReceiptDispatchV1 } from '../../createCliDeploymentActionDeps';
import { acquirePrivateServiceContainerBridge, type PrivateServiceContainerBridge } from './privateServiceContainerBridge';
import { createServiceReferenceForwardCustody } from './serviceReferenceForwardCustody';
import { readDeploymentReceiptHistoryHeadersForHost, type DeploymentLiveReferencesForHost } from '../../readReceiptForHost';
import { createAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { createDeploymentSourceMaterializationPort } from './exactCommitRelease';
import { createScmBackendRegistry } from '@/scm/registry';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import { computeActionInputApprovalDigestV1 } from '@happier-dev/protocol/actions/decisionAuthority';
import { createDeploymentApprovalScopeResolverV1 } from '@happier-dev/protocol/deployments/deploymentApprovalScopeV1';
import type { ActionExecutorDeps } from '@happier-dev/protocol/actions/executor/types';
import { readMachineSecretGrantTestSeedForIdentity } from '@/deployments/secrets/machineSecretGrant.testkit';

it.each(['remote-refusal', 'fleet-refusal', 'remote-throw'] as const)(
    'preserves the native volume review refusal for recovery: %s', async scenario => {
        const environment = createDeploymentEnvironmentDetailV1();
        environment.environment.controllerMachineId = 'controller-machine';
        const link = environment.targetLinks[0].targetLink;
        link.machines = ['machine-a'];
        link.members = [{ machineId: 'machine-a', installationId: 'installation-a', state: 'active' }];
        if (scenario === 'fleet-refusal') link.members.push({ machineId: 'machine-b',
            installationId: 'installation-b', state: 'active' });
        const refusal = { ok: false as const, errorCode: 'unsupported_action', error: 'unsupported_action',
            effectAttempted: false, details: { reason: 'native_executor_unavailable',
                remedy: 'Update the target Machine daemon before reviewing its named volumes.' },
            failureCause: { phase: 'deployment.teardown.preview', errorClass: 'Error' as const,
                errorCode: 'unsupported_action', httpStatus: null } };
        // Home records and the cross-Machine transport are genuine IO boundaries.
        const teardown = createOwnServerTeardownForHost({ serverId: 'home', machineId: 'controller-machine',
            credentials: { token: 'test-token', encryption: null }, serverHttpBaseUrl: 'https://unused-home.test',
            runtime: { async acquire() { throw new Error('Review cannot acquire workload execution'); } },
            async readEnvironment() { return environment; },
            async *readBuildHistory() { yield createDeploymentReceiptDetailV1(); },
            async *readHistoryHeaders() { yield createDeploymentReceiptDetailV1().deployment; },
            async readReceipt() { throw new Error('No receipt mutation is admitted'); },
            async writeTransition() { throw new Error('No receipt mutation is admitted'); },
            async findReceipt() { return null; },
            async createCandidate() { throw new Error('Preview cannot create a candidate'); },
            async sendChild() {
                if (scenario === 'remote-throw') throw Object.assign(new Error('machine_unavailable'), { code: 'machine_unavailable' });
                return refusal;
            },
        });
        const result = await teardown.preview({ serverId: 'home', environmentId: environment.environment.id,
            targetLinkId: link.id, reason: 'manual', mode: 'preview' }, {});
        if (scenario !== 'remote-throw') expect(result).toEqual(refusal);
        else expect(result).toMatchObject({ ok: false, errorCode: 'machine_unavailable',
            effectAttempted: false, failureCause: { phase: 'deployment.teardown.preview', errorClass: 'Error',
                errorCode: null, httpStatus: null } });
    });

it.each(['exact', 'changed-input'] as const)(
    'retains the person’s confirmation through never-deployed Compose removal preparation: %s', async confirmation => {
        const actionId = 'deployments.teardown';
        const environment = createDeploymentEnvironmentDetailV1();
        delete environment.targetLinks[0].targetLink.activeDeploymentId;
        const input = { serverId: 'home', environmentId: environment.environment.id,
            targetLinkId: 'target-link', requestKey: 'remove-confirmed-empty', reason: 'manual' as const,
            removeEnvironment: true as const, volumes: [] };
        // Home records and Artifact persistence are host IO. Preparation,
        // confirmation custody and approval policy use their real owners.
        const teardown = createOwnServerTeardownForHost({ serverId: 'home', machineId: 'machine-a',
            credentials: { token: 'test-token', encryption: null }, serverHttpBaseUrl: 'https://unused-home.test',
            runtime: { async acquire() { throw new Error('No native work was admitted'); } },
            async readEnvironment() { return environment; },
            async *readBuildHistory() {},
            async *readHistoryHeaders() {},
            async readReceipt() { throw new Error('No receipt is required'); },
            async writeTransition() { throw new Error('No receipt is required'); },
            async findReceipt() { return null; },
            async createCandidate() { throw new Error('No content is required'); },
        });
        let approvals = 0;
        const effects: unknown[] = [];
        const storage: NonNullable<ActionExecutorDeps['deploymentAction']> = async (id, admitted) => {
            if (id === 'deployments.environments.get') return { ok: true,
                environment: environment.environment, targetLinks: environment.targetLinks.map(row => row.targetLink) };
            expect(id).toBe(actionId);
            effects.push(admitted);
            return { ok: true, environmentId: input.environmentId, revision: environment.environment.revision + 1,
                nothingDeployed: true, environmentRemoved: true };
        };
        const executor = createActionExecutor({ deploymentAction: storage,
            resolveEnvironmentApprovalScope: createDeploymentApprovalScopeResolverV1(storage),
            prepareDeploymentTeardown: teardown.prepare,
            approvalsCreate: async () => { approvals++; return { artifactId: 'duplicate-person-review' }; },
        });
        const result = await executor.execute(actionId, input, { surface: 'ui', authority: 'present_user',
            actionCaller: { kind: 'host' }, serverId: 'home', runtimeAccountId: 'owner',
            actionRequestId: input.requestKey, externalActionTarget: { kind: 'machine', machineId: 'machine-a' },
            actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, actions: { [actionId]: { approvalRequiredSurfaces: ['ui'] } } }),
            presentUserConfirmation: { actionId, inputDigest: computeActionInputApprovalDigestV1(actionId,
                confirmation === 'exact' ? input : { ...input, environmentId: 'another-environment' }),
                accountId: 'owner', serverId: 'home', requestId: input.requestKey,
                target: { kind: 'machine', machineId: 'machine-a' } },
        });
        if (confirmation === 'exact') {
            expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { environmentRemoved: true } });
            expect(effects).toEqual([expect.objectContaining({ environmentId: input.environmentId,
                nothingDeployed: true, removeEnvironment: true, expectedRevision: environment.environment.revision })]);
            expect(approvals).toBe(0);
        } else {
            // Changed operands need a fresh product review; an own-UI request
            // cannot replace that review with a self-approval Artifact.
            expect(result, JSON.stringify(result)).toMatchObject({ ok: false,
                errorCode: 'action_interactive_review_required' });
            expect(effects).toEqual([]);
            expect(approvals).toBe(0);
        }
    });

it('names the serving Project, installation, services and kept data in a native removal review', async () => {
    const environment = createDeploymentEnvironmentDetailV1();
    environment.environment.controllerMachineId = 'controller-machine';
    const link = environment.targetLinks[0].targetLink;
    const serving = createDeploymentReceiptDetailV1();
    serving.deployment.id = 'serving-receipt';
    serving.deployment.environmentId = environment.environment.id;
    serving.deployment.targetLinkId = link.id;
    link.activeDeploymentId = serving.deployment.id;
    const other = createDeploymentReceiptDetailV1();
    other.deployment.id = 'newer-attempt';
    other.deployment.environmentId = environment.environment.id;
    other.deployment.targetLinkId = link.id;
    const member = link.members[0]!;
    serving.content.ownServer = {
        approvedInputBasis: { v: 1, environmentId: environment.environment.id, environmentRevision: environment.environment.revision,
            targetLinkId: link.id, targetLinkRevision: link.revision, sourceIntent: serving.content.sourceIntent,
            manifestFingerprint: 'manifest', configInputDigests: [], physicalProjectName: 'corner-bakery', toolVersion: '2',
            services: ['web', 'database'], profiles: [], members: link.members, bindings: [], images: [] },
        sources: [{ machineId: member.machineId, installationId: member.installationId, role: 'runtime',
            deploymentId: serving.deployment.id, manifestFingerprint: 'manifest',
            manifestEntries: [], rootFingerprint: 'root', sharedBinds: [], namedVolumes: [{ volume: 'postgres-data', physicalName: 'bakery_data' }] }],
    };
    const teardown = createOwnServerTeardownForHost({ serverId: 'home', machineId: 'controller-machine',
        credentials: { token: 'test-token', encryption: null }, serverHttpBaseUrl: 'https://unused-home.test',
        runtime: { async acquire() { throw new Error('Review cannot execute'); },
            async acquireTeardown() { throw new Error('Review cannot execute'); } },
        async sendChild(job) {
            expect(job).toMatchObject({ kind: 'prepare', actionId: 'deployments.teardown',
                machineId: member.machineId, installationId: member.installationId });
            return { ok: true, kind: 'preview', volumes: [{ name: 'bakery_data', machineId: member.machineId }] };
        },
        async readEnvironment() { return environment; },
        async *readBuildHistory() { yield other; yield serving; },
        async *readHistoryHeaders() { yield other.deployment; yield serving.deployment; },
        async readReceipt() { return serving; },
        async writeTransition() { throw new Error('Review cannot settle'); },
        async findReceipt() { return null; },
        async createCandidate(_environment, content) {
            expect(content.teardown?.resources.filter(resource => resource.kind === 'data')).toEqual([
                { id: 'bakery_data', kind: 'data', machineId: member.machineId, ownership: 'owned', disposition: 'retain' },
            ]);
            return { contentArtifactId: 'candidate', contentHeaderVersion: 1, contentBodyVersion: 1 };
        },
    });
    const result = await teardown.prepare({ readWorkflowInvocation: async () => { throw new Error('No Workflow invocation'); },
        input: { serverId: 'home', environmentId: environment.environment.id, targetLinkId: link.id,
            requestKey: 'remove-serving', reason: 'manual', removeEnvironment: true }, context: {} });
    expect(result).toMatchObject({ preview: { removal: {
        projectSourceId: environment.environment.projectSourceId,
        placements: [{ machineId: member.machineId, services: ['web', 'database'] }],
        volumes: [{ name: 'postgres-data', machineId: member.machineId, removed: false }],
    } } });
});

it.each(['empty', 'unavailable', 'other-target-deployed'] as const)(
    'removes a never-deployed repository Environment without content or native preparation: %s', async history => {
        const environment = createDeploymentEnvironmentDetailV1();
        delete environment.targetLinks[0].targetLink.activeDeploymentId;
        const prior = createDeploymentReceiptDetailV1();
        prior.deployment.targetLinkId = 'other-target';
        let privateHistoryOpens = 0;
        let historyPages = 0;
        const headers = {
            async *readHistoryHeaders() {
                historyPages++;
                if (history === 'unavailable') throw Object.assign(new Error('History is incomplete'), { code: 'deployment_content_unavailable' });
                if (history === 'other-target-deployed') yield prior.deployment;
            },
        };
        const teardown = createOwnServerTeardownForHost({ serverId: 'home', machineId: 'machine-a',
            credentials: { token: 'test-token', encryption: null }, serverHttpBaseUrl: 'https://unused-home.test',
            runtime: { async acquire() { throw new Error('No native work was admitted'); } },
            async readEnvironment() { return environment; },
            async *readBuildHistory(request) {
                if (request.targetLinkId === undefined) historyPages++;
                if (history === 'unavailable') throw Object.assign(new Error('History is incomplete'), { code: 'deployment_content_unavailable' });
                if (history === 'other-target-deployed' && request.targetLinkId === undefined) {
                    privateHistoryOpens++;
                    yield prior;
                }
            },
            ...headers,
            async readReceipt() { throw new Error('No receipt is required'); },
            async writeTransition() { throw new Error('No receipt is required'); },
            async findReceipt() { return null; },
            async createCandidate() { throw new Error('No content is required'); },
        });
        const prepared = await teardown.prepare({ readWorkflowInvocation: async () => { throw new Error('This teardown must not read a Workflow invocation'); }, input: { serverId: 'home', environmentId: environment.environment.id,
            targetLinkId: 'target-link', requestKey: 'remove-empty', reason: 'manual', removeEnvironment: true, volumes: [] }, context: {} });
        if (history === 'empty') expect(prepared).toMatchObject({ input: { nothingDeployed: true, removeEnvironment: true } });
        else expect(prepared).toMatchObject({ ok: false });
        expect(historyPages).toBe(1);
        expect(privateHistoryOpens).toBe(0);
    });

it('prepares the existing receiptless removal when a PR closes before its first native deployment', async () => {
    const environment = createDeploymentEnvironmentDetailV1();
    environment.environment.purpose = 'preview';
    delete environment.targetLinks[0].targetLink.activeDeploymentId;
    const teardown = createOwnServerTeardownForHost({ serverId: environment.environment.serverId, machineId: 'machine-a',
        credentials: { token: 'test-token', encryption: null }, serverHttpBaseUrl: 'https://unused-home.test',
        runtime: { async acquire() { throw new Error('No workload was deployed'); },
            async acquireTeardown() { throw new Error('Empty removal does not admit native effects'); } },
        async readEnvironment() { return environment; },
        async *readHistoryHeaders() {},
        async *readBuildHistory() {},
        async readReceipt() { throw new Error('No receipt exists'); },
        async writeTransition() { throw new Error('No receipt exists'); },
        async findReceipt() { return null; },
        async createCandidate() { throw new Error('No source or receipt is required'); },
    });
    await expect(teardown.prepare({ readWorkflowInvocation: async () => { throw new Error('No Workflow capture is required'); },
        input: { serverId: environment.environment.serverId, environmentId: environment.environment.id,
            requestKey: 'close-empty-preview', reason: 'previewClosed' }, context: {} }))
        .resolves.toMatchObject({ input: { nothingDeployed: true, removeEnvironment: true },
            preview: { removal: { removeEnvironment: true } } });
});

// The canonical executable Docker fixture uses a POSIX shebang.
it.skipIf(process.platform === 'win32').each((['local-remove-environment', 'local-remove-with-promotion', 'local-image-in-use', 'local-native', 'adopted-managed', 'adopted-managed-after-partial-rollout', 'adopted-target-replay', 'adopted-before-first-deploy', 'adopted-wrong-engine', 'local-telemetry-relay', 'remote-already-absent', 'remote-fleet-absent', 'remote-native', 'remote-retry', 'remote-reconcile', 'remote-unknown', 'remote-caddy', 'remote-caddy-primary', 'remote-caddy-primary-reconcile', 'remote-caddy-after-tunnel-retirement', 'remote-caddy-other-endpoint', 'remote-observation-denied', 'never-deployed', 'other-link', 'missing-tool', 'engine-unreachable', 'observation-denied', 'removal-denied'] as const
).filter(scenario => scenario !== 'local-telemetry-relay' || process.platform === 'linux'))(
    'settles native teardown truthfully: %s', async scenario => {
        const adopted = scenario.startsWith('adopted-');
        const adoptedPartialRollout = scenario === 'adopted-managed-after-partial-rollout';
        const adoptedManaged = scenario === 'adopted-managed' || adoptedPartialRollout;
        const adoptedTargetReplay = scenario === 'adopted-target-replay';
        const adoptedBeforeDeploy = scenario === 'adopted-before-first-deploy';
        const adoptedWrongEngine = scenario === 'adopted-wrong-engine';
        const reviewsVolumes = scenario === 'remote-native' || adoptedManaged || adoptedTargetReplay;
        const telemetryRelay = scenario === 'local-telemetry-relay';
        const root = await mkdtemp(join(tmpdir(), 'happier-teardown-cause-'));
        const originalHome = configuration.happyHomeDir;
        const environment = createDeploymentEnvironmentDetailV1();
        const link = environment.targetLinks[0].targetLink;
        const remote = scenario.startsWith('remote-');
        // ROWS-OWNSERVER #183 and #184 showed Caddy alone on the retained
        // primary network. TUNNEL-LIVE #184 showed an empty guest and a
        // still-deployed target after tunnel retirement. Exercise both first
        // removal and already-absent paths with the retained dependency.
        const afterTunnelRetirement = scenario === 'remote-caddy-after-tunnel-retirement';
        const caddyPrimary = scenario === 'remote-caddy-primary' || scenario === 'remote-caddy-primary-reconcile' || afterTunnelRetirement;
        const reconcile = scenario === 'remote-reconcile' || scenario === 'remote-caddy-primary-reconcile';
        const imageInUse = scenario === 'local-image-in-use';
        // FLEET-REPLAY-1123 cut 52: a reviewed Delete left four holder archives (115 MB) behind.
        const holdsArchives = scenario === 'local-remove-environment' || scenario === 'local-remove-with-promotion';
        const removesEnvironment = holdsArchives || imageInUse || caddyPrimary || telemetryRelay || adoptedManaged;
        const auditsImages = holdsArchives || imageInUse || scenario === 'local-native';
        if (remote) environment.environment.controllerMachineId = 'controller-machine';
        link.machines = ['machine-a'];
        link.members = [{ machineId: 'machine-a', installationId: 'installation-a', state: 'active' }];
        if (scenario === 'remote-fleet-absent') {
            link.machines.push('machine-b');
            link.members.push({ machineId: 'machine-b', installationId: 'installation-b', state: 'active' });
        }
        delete link.activeDeploymentId;
        if (scenario === 'other-link') environment.targetLinks.push({ ...environment.targetLinks[0], targetLink: {
            ...structuredClone(link), id: 'retained-target-link',
        } });
        const prior = createDeploymentReceiptDetailV1();
        if (adopted) {
            environment.targetLinks[0].content = { nativeOrigin: {
                projectName: 'preexisting-compose-project', dockerEndpoint: 's0-docker-engine',
                workingDirectory: root, capture: { installationId: 'installation-a' },
            } };
            if (!adoptedBeforeDeploy) {
                prior.deployment = { ...prior.deployment, id: 'adopted-serving-release', targetLinkId: link.id,
                    environmentId: environment.environment.id };
                link.activeDeploymentId = prior.deployment.id;
                prior.content.machineResults = [{ machineId: 'machine-a', installationId: 'installation-a', steps: [],
                    activation: 'succeeded', health: 'healthy', currentDeploymentId: prior.deployment.id,
                    adoptedComposeActivation: { projectName: 'preexisting-compose-project',
                        containers: [{ id: '9'.repeat(64), service: 'app' }],
                        networkIds: adoptedManaged ? ['owned-network', 'held-network'] : ['owned-network'],
                        namedVolumes: ['app_data', 'app_logs'], externalVolumes: ['external_data'] } }];
            }
        }
        const partial = adoptedPartialRollout ? structuredClone(prior) : undefined;
        if (partial) {
            partial.deployment = { ...partial.deployment, id: 'adopted-newer-release', state: 'failed' };
            const older = prior.content.machineResults[0]!;
            const newer = partial.content.machineResults[0]!;
            newer.currentDeploymentId = partial.deployment.id;
            older.adoptedComposeActivation!.containers = [{ id: '8'.repeat(64), service: 'app' }];
        }
        if (holdsArchives) prior.deployment = { ...prior.deployment, id: 'abandoned-release' };
        if (reviewsVolumes) {
            prior.content.ownServer = {
                approvedInputBasis: { v: 1, environmentId: environment.environment.id, environmentRevision: environment.environment.revision,
                    targetLinkId: link.id, targetLinkRevision: link.revision, sourceIntent: prior.content.sourceIntent,
                    manifestFingerprint: 'manifest', configInputDigests: [], physicalProjectName: adopted ? 'preexisting-compose-project' : 'app', toolVersion: '2',
                    services: ['web', 'database'], profiles: [], members: link.members, bindings: [], images: [] },
                sources: [{ machineId: 'machine-a', installationId: 'installation-a', role: 'runtime',
                    deploymentId: prior.deployment.id, manifestFingerprint: 'manifest', manifestEntries: [], rootFingerprint: 'root',
                    sharedBinds: [], namedVolumes: [{ volume: 'postgres-data', physicalName: 'app_data' },
                        { volume: 'logs', physicalName: 'app_logs' }] }],
            };
        }
        const receipt = createDeploymentReceiptDetailV1();
        receipt.deployment = { ...receipt.deployment, operation: 'teardown', state: 'queued', revision: 1,
            environmentId: environment.environment.id, targetLinkId: link.id };
        receipt.content = DeploymentOwnServerContentV1Schema.parse({ ...receipt.content, machineResults: [], teardown: {
            reason: 'manual', targetLinkRevision: link.revision,
            machines: link.members.map(({ machineId, installationId }) => ({ machineId, installationId })),
            resources: link.machines.map(machineId => ({ id: environment.environment.id, kind: 'workload', machineId, ownership: 'owned', disposition: 'remove' })), proofs: [],
        } });
        if (scenario === 'remote-retry' || reconcile || scenario === 'remote-unknown') {
            receipt.deployment.state = scenario === 'remote-retry' ? 'failed' : 'outcome_unknown';
            receipt.deployment.revision = 3;
            receipt.content.failure = { code: 'domain_native_failed', phase: 'cleanup', remedy: 'Retry Domain retirement.' };
            receipt.content.teardown!.proofs = [
                ...(['admit', 'settleDeploy'] as const).map(step => ({ step, machineId: 'machine-a',
                    installationId: 'installation-a', state: 'succeeded' as const, resources: [] })),
                { step: 'removeTarget', machineId: 'machine-a', installationId: 'installation-a',
                    state: scenario === 'remote-retry' ? 'failed' : 'outcome_unknown', resources: [], reason: 'removal_unproved' },
            ];
        }
        const credentials = { token: 'test-token', encryption: null };
        // The app shares a port on a private network; Happier's firewall lets it through until the app is gone.
        const sharesPrivately = scenario === 'local-native' || scenario === 'remote-already-absent' || scenario === 'removal-denied';
        if (sharesPrivately) environment.content!.ownServer = { rollout: 'recreate', autoRestorePreviousRelease: false,
            serviceExports: [{ key: 'database', service: 'database', containerPort: 5432, scheme: 'tcp', exposure: 'privateNetwork',
                privateNetwork: 'shop-net' }] };
        const firewallChanges: unknown[] = [];
        const observesRetirement = imageInUse || scenario === 'local-native' || telemetryRelay || scenario === 'remote-already-absent'
            || scenario === 'remote-native' || caddyPrimary || scenario === 'remote-observation-denied' || scenario === 'remote-caddy-other-endpoint';
        let mounted: Awaited<ReturnType<typeof createAdmittedPluginRuntimeFixture>> | undefined;
        let relay: PrivateServiceContainerBridge | undefined;
        let observerStops = 0;
        // Substitute persisted Home/installation records and the OS process port only.
        // Tool lookup, native runtime, own-server boundary and receipt continuation are real.
        const settings = await persistence.readSettings();
        vi.spyOn(persistence, 'readSettingsWithServerProfileObservations').mockResolvedValue({ ...settings, servers: { home: {
            id: 'home', name: 'Home', serverUrl: 'https://teardown-home.test', webappUrl: 'https://teardown-home.test',
            createdAt: 1, updatedAt: 1, homeConnectionDescriptorAuthority: 'exact',
            homeConnectionDescriptor: HomeConnectionDescriptorV1Schema.parse({ v: 1, homeServerIdentityId: 'srv_teardown_home',
                canonicalServerUrl: 'https://teardown-home.test', revision: 1,
                endpoints: [{ kind: 'https', url: 'https://teardown-home.test' }] }),
        }, 'other-home': {
            id: 'other-home', name: 'Other Home', serverUrl: 'https://other-teardown-home.test', webappUrl: 'https://other-teardown-home.test',
            createdAt: 1, updatedAt: 1, homeConnectionDescriptorAuthority: 'exact',
            homeConnectionDescriptor: HomeConnectionDescriptorV1Schema.parse({ v: 1, homeServerIdentityId: 'srv_other_teardown_home',
                canonicalServerUrl: 'https://other-teardown-home.test', revision: 1,
                endpoints: [{ kind: 'https', url: 'https://other-teardown-home.test' }] }),
        } } });
        vi.spyOn(installationStore, 'readOrCreateInstallationXWingSeed').mockImplementation(readMachineSecretGrantTestSeedForIdentity);
        vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue({ version: 1,
            installationId: 'installation-a', createdAt: 1, publicKey: '', privateKey: '' });
        try {
            Reflect.set(configuration, 'happyHomeDir', root);
            mounted = await createAdmittedPluginRuntimeFixture({ happyHomeDir: root,
                runtimeOptions: { pluginIds: [] } });
            const tools = join(root, 'tools');
            const processFailure = scenario.endsWith('denied') || scenario === 'engine-unreachable';
            const caddy = scenario.startsWith('remote-caddy');
            const caddyId = 'c'.repeat(64);
            const docker = adopted || auditsImages || telemetryRelay || scenario === 'remote-already-absent' || scenario === 'remote-fleet-absent'
                || scenario === 'remote-native' || scenario === 'remote-retry' || scenario === 'remote-reconcile' || scenario === 'remote-unknown' || caddy ? await createOwnServerDockerBoundary(tools, caddy ? {
                nativeCaddy: { Id: caddyId, Name: '/happier-caddy',
                    Config: { Image: nativeCaddyImage, Cmd: ['caddy', 'run', '--resume', '--config', '/etc/caddy/happier.json'],
                        Labels: { 'dev.happier.machine-setup.recipe': 'caddy@1' } },
                    HostConfig: { RestartPolicy: { Name: 'unless-stopped' }, Mounts: [], ...(caddyPrimary ? { NetworkMode: 'app' } : {}) },
                    State: { Running: true, Status: 'running' },
                    NetworkSettings: { Networks: { app: { NetworkID: 'owned-network' }, sibling: { NetworkID: 'foreign-network' } } } },
            } : adoptedWrongEngine ? { engineId: 'another-docker-engine' } : undefined) : undefined;
            if (processFailure) await createOwnServerDockerBoundary(tools);
            vi.stubEnv('PATH', processFailure || docker ? `${tools}${delimiter}${process.env.PATH ?? ''}` : tools);
            const nativeRuntime = createOwnServerDeploymentRuntimeForHost({ credentials, serverId: 'home',
                serverHttpBaseUrl: 'https://teardown-home.test', machineId: 'machine-a',
                resolveRequesterIdentity: async () => ({ kind: 'unknown', reason: 'requester_authority_unavailable' }),
                async acquirePluginRuntimeRegistryLease() {
                    const lease = mounted?.controller.tryAcquireRuntimeRegistry();
                    if (!lease) throw new Error('Installed runtime unavailable');
                    return lease;
                } });
            const runtime = { ...nativeRuntime, acquireTeardown: async (...args: Parameters<NonNullable<typeof nativeRuntime.acquireTeardown>>) => {
                    const native = await nativeRuntime.acquireTeardown!(...args);
                    if (docker) await mkdir(native.deploymentRoot, { recursive: true });
                    if (!processFailure) return native;
                    await mkdir(native.deploymentRoot, { recursive: true });
                    let inventories = 0;
                    const run: typeof native.nativeIo.run = async request => {
                        if (request.args[0] === 'info') return { exitCode: 0, stdout: JSON.stringify({ ID: 'engine-a', OperatingSystem: 'Linux' }), stderr: '' };
                        if (scenario === 'removal-denied' && inventories++ === 0) return { exitCode: 0, stdout: 'owned-container\n', stderr: '' };
                        throw Object.assign(new Error('private-command-output token=PRIVATE_SENTINEL'), {
                            code: scenario === 'engine-unreachable' ? 'ECONNREFUSED' : scenario.endsWith('observation-denied') ? 'EACCES' : 'ENOSPC',
                        });
                    };
                    return { ...native, nativeIo: { ...native.nativeIo, run } };
                } };
            let environmentReads = 0;
            let privateHistoryOpens = 0;
            const otherLineage = { ...prior.deployment, id: 'unrelated-lineage', targetLinkId: 'foreign-target' };
            const otherEnvironment = { ...prior.deployment, id: 'unrelated-environment', environmentId: 'foreign-environment' };
            // Home tells the Delete executor which origins a live Environment's deployment still descends from.
            const pinnedOrigin = { ...prior.deployment, id: 'pinned-release' };
            const headers = {
                readHistoryHeaders({ environmentId, targetLinkId, liveReferences }: Readonly<{ environmentId: string; targetLinkId?: string;
                    liveReferences?: DeploymentLiveReferencesForHost }>) {
                    const retained = scenario !== 'never-deployed' && scenario !== 'other-link'
                        ? [...(partial ? [partial.deployment] : []), prior.deployment] : [];
                    const promoted = scenario === 'local-remove-with-promotion';
                    return readDeploymentReceiptHistoryHeadersForHost({ environmentId, ...(liveReferences ? { liveReferences } : {}),
                        lineage: targetLinkId === undefined ? undefined : new Set([targetLinkId]),
                        async readPage(cursor) {
                            return cursor ? { ok: true, items: promoted ? [...retained, pinnedOrigin] : retained,
                                nextCursor: null, liveReferencedDeploymentIds: promoted ? [pinnedOrigin.id] : [] }
                                : { ok: true, items: [receipt.deployment, otherLineage], nextCursor: 'next-page', liveReferencedDeploymentIds: [] };
                        },
                    });
                },
            };
            const host: OwnServerDeploymentTargetHostInput = { credentials, serverId: 'home',
                serverHttpBaseUrl: 'https://teardown-home.test', machineId: 'machine-a', runtime,
                async readEnvironment() {
                    environmentReads++;
                    return structuredClone(environment);
                },
                async readReceipt({ deploymentId }) {
                    return structuredClone(adopted && deploymentId === prior.deployment.id ? prior : receipt);
                },
                async *readBuildHistory() {
                    privateHistoryOpens++;
                    yield structuredClone(receipt);
                    if (partial) yield structuredClone(partial);
                    if (scenario !== 'never-deployed' && scenario !== 'other-link' && !adoptedBeforeDeploy) {
                        privateHistoryOpens++;
                        yield structuredClone(prior);
                    }
                },
                async writeTransition(input) {
                    receipt.content = DeploymentOwnServerContentV1Schema.parse(input.content);
                    receipt.deployment = { ...receipt.deployment, state: input.state, revision: receipt.deployment.revision + 1 };
                    return { ok: true, environmentId: environment.environment.id, revision: environment.environment.revision,
                        deploymentId: receipt.deployment.id, deploymentRevision: receipt.deployment.revision, state: input.state };
                } };
            // Administrator access and the root writer are the boundary; machineFirewall.composed owns what they do.
            const captureNativeSetup = (): DomainNativeSetupForHost => ({
                readDesired: async () => ({ status: 'ready', source: 'default', policy: createEmptyMachineSetupDesiredV1(), metadataVersion: 0 }),
                elevation: { observe: async () => { throw new Error('Unexpected administrator observation'); },
                    readPolicy: async () => { throw new Error('Unexpected administrator policy'); } },
                async settleCaddyFirewall(change) {
                    firewallChanges.push({ machineId: change.machineId, share: change.privateWorkloadBindings });
                    if (scenario === 'remote-already-absent') throw new Error('administrator_access_refused');
                } });
            const targetTeardown = createOwnServerTeardownForHost({ ...host, ...headers, captureNativeSetup, async findReceipt() { return null; },
                async createCandidate() { throw new Error('Native child cannot create a candidate'); } });
            const secondTeardown = createOwnServerTeardownForHost({ ...host, ...headers, machineId: 'machine-b',
                runtime: createOwnServerDeploymentRuntimeForHost({ credentials, serverId: 'home',
                    serverHttpBaseUrl: 'https://teardown-home.test', machineId: 'machine-b',
                    resolveRequesterIdentity: async () => ({ kind: 'unknown', reason: 'requester_authority_unavailable' }),
                    async acquirePluginRuntimeRegistryLease() {
                        const lease = mounted?.controller.tryAcquireRuntimeRegistry();
                        if (!lease) throw new Error('Installed runtime unavailable');
                        return lease;
                    } }),
                async findReceipt() { return null; },
                async createCandidate() { throw new Error('Native child cannot create a candidate'); } });
            if (scenario === 'never-deployed') {
                const { acquireTeardownReview: _review, ...withoutVolumeReview } = host.runtime;
                const neverDeployed = createOwnServerTeardownForHost({ ...host, ...headers, runtime: withoutVolumeReview,
                    async findReceipt() { return null; },
                    async createCandidate() { throw new Error('Preview must not create a candidate'); } });
                expect(await neverDeployed.preview({ serverId: 'home', environmentId: environment.environment.id,
                    targetLinkId: link.id, reason: 'manual', mode: 'preview' }, {}))
                    .toEqual({ ok: true, kind: 'preview', volumes: [] });
            }
            const remoteJobs: string[] = [];
            let retainedImages: ReturnType<typeof resolveNativeComposeDeploymentImageReferences> | undefined;
            let environmentRoot: string | undefined, emptyRelease: string | undefined, keptSource: string | undefined;
            let foreignEmptyDirectory: string | undefined;
            let foreignEnvironmentTag: string | undefined;
            const archives: Record<string, string> = {};
            if (docker) {
                const identity = await resolveOwnServerDeploymentIdentityForHost({ happierHomeDir: root,
                    serverId: 'home', environmentId: environment.environment.id });
                await mkdir(identity.deploymentRoot, { recursive: true });
                if (auditsImages) {
                    environmentRoot = join(identity.deploymentRoot, identity.environmentInstanceId);
                    emptyRelease = join(environmentRoot, 'builds', 'expired-release', 'empty');
                    foreignEmptyDirectory = join(identity.deploymentRoot, 'different-environment', 'kept');
                    await mkdir(emptyRelease, { recursive: true });
                    await mkdir(foreignEmptyDirectory, { recursive: true });
                    if (holdsArchives) {
                        const seed = async (serverId: string, environmentId: string, deploymentId: string) => {
                            const placement = await resolveOwnServerDeploymentIdentityForHost({ happierHomeDir: root, serverId, environmentId });
                            const archive = resolveOwnServerImageArchivePathForHost({ deploymentRoot: placement.deploymentRoot,
                                environmentInstanceId: placement.environmentInstanceId, deploymentId }, 'a'.repeat(64));
                            await mkdir(archive.rootPath, { recursive: true });
                            await writeFile(archive.path, `archive ${serverId} ${environmentId} ${deploymentId}`);
                            return archive.path;
                        };
                        Object.assign(archives, { abandoned: await seed('home', environment.environment.id, prior.deployment.id),
                            otherEnvironment: await seed('home', otherEnvironment.environmentId, otherEnvironment.id),
                            otherHome: await seed('other-home', environment.environment.id, prior.deployment.id),
                            ...(scenario === 'local-remove-with-promotion' ? {
                                pinned: await seed('home', environment.environment.id, pinnedOrigin.id),
                            } : {}) });
                    }
                    if (imageInUse) {
                        keptSource = join(environmentRoot, 'builds', 'kept', 'runtime-data');
                        await mkdir(join(keptSource, '..'), { recursive: true });
                        await writeFile(keptSource, 'runtime bytes');
                        await symlink(foreignEmptyDirectory, join(environmentRoot, 'builds', 'redirected'), 'dir');
                    }
                    const image = await docker.registerImage('web', 'retained');
                    const deploymentId = 'prior-release';
                    retainedImages = resolveNativeComposeDeploymentImageReferences({ environmentInstanceId: identity.environmentInstanceId,
                        deploymentId, image });
                    foreignEnvironmentTag = resolveNativeComposeDeploymentImageReferences({ environmentInstanceId: 'another-environment',
                        deploymentId, image }).ownedTag;
                    const imageId = await docker.setImagePruneState(image.configDigest, { repoTags: [retainedImages.ownedTag,
                        retainedImages.activationRef, foreignEnvironmentTag, 'nginx:alpine'], repoDigests: [] });
                    if (imageInUse) await docker.setImageContainerReference(imageId, 'running', 'unrelated-project');
                }
                const projectName = environment.targetLinks[0].content?.nativeOrigin?.projectName ?? identity.projectName;
                if (adopted) await docker.setImageContainerReference(`sha256:${'1'.repeat(64)}`, 'running', 'preexisting-compose-project-other');
                if (scenario !== 'remote-already-absent' && scenario !== 'remote-fleet-absent' && !reconcile && !afterTunnelRetirement) {
                    // Image VOLUME data (for example Postgres) that Docker created anonymously.
                    await docker.seedComposeGeneration(projectName, undefined,
                        reviewsVolumes ? ['a'.repeat(64)] : []);
                }
                if (adoptedManaged) {
                    // The original Compose file can start a service omitted from Happier's activated definition.
                    await docker.setImageContainerReference(`sha256:${'2'.repeat(64)}`, 'running', projectName, 'held-network', undefined, 'omitted-service');
                    await docker.seedNetwork('held-network', projectName);
                    await docker.seedNetwork('external-network', projectName);
                    await docker.seedVolume('external_data', projectName);
                }
                if (scenario === 'local-native') {
                    await docker.seedNetwork('prior-lineage-network', resolveNativeComposeCandidateProjectName(identity.projectName, prior.deployment.id));
                    await docker.seedNetwork('other-lineage-network', resolveNativeComposeCandidateProjectName(identity.projectName, otherLineage.id));
                    await docker.seedNetwork('other-environment-network', resolveNativeComposeCandidateProjectName(identity.projectName, otherEnvironment.id));
                }
                if (reviewsVolumes || adopted) {
                    await docker.seedVolume('app_data', projectName);
                    await docker.seedVolume('app_logs', projectName);
                    await docker.seedVolume('foreign_data', adopted ? 'preexisting-compose-project-other' : 'unrelated-project');
                }
                if (scenario !== 'remote-already-absent' && scenario !== 'remote-fleet-absent' && (caddyPrimary || !reconcile)) await docker.seedNetwork('owned-network', projectName,
                    caddy ? [caddyId, ...(scenario === 'remote-caddy-other-endpoint' ? ['unrelated-endpoint'] : [])] : [],
                    telemetryRelay ? { subnet: '172.21.0.0/16', gateway: '172.21.0.1' } : undefined);
                await docker.seedNetwork('foreign-network', 'unrelated-project', caddy ? [caddyId] : []);
                if (telemetryRelay) {
                    const engine = { id: 's0-docker-engine', kind: 'native' as const };
                    const runDocker = promisify(execFile);
                    relay = await acquirePrivateServiceContainerBridge({ engine, networkId: 'owned-network',
                        route: { key: JSON.stringify([identity.environmentInstanceId, prior.deployment.id, 'telemetry']) },
                        forward: { host: '127.0.0.1', port: 9 }, docker: { engineId: engine.id, async run(args) {
                            try {
                                const output = await runDocker(docker.executablePath, [...args]);
                                return { ...output, exitCode: 0 };
                            } catch (error) {
                                if (!error || typeof error !== 'object' || !('code' in error) || typeof error.code !== 'number') throw error;
                                return { exitCode: error.code, stdout: 'stdout' in error ? String(error.stdout) : '',
                                    stderr: 'stderr' in error ? String(error.stderr) : '' };
                            }
                        } },
                    });
                    expect(await docker.readNetworkEndpoints(relay.networkId)).toHaveLength(1);
                }
            }
            if (observesRetirement) {
                const document = JSON.stringify({ services: { web: { image: 'example/web:1' } } });
                for (const [serverId, environmentId] of [['home', environment.environment.id], ['home', 'unrelated-environment'],
                    ['other-home', environment.environment.id]] as const) {
                    const identity = await resolveOwnServerDeploymentIdentityForHost({ happierHomeDir: root, serverId, environmentId });
                    const materializer = createDeploymentSourceMaterializationPort({ registry: createScmBackendRegistry([]),
                        async admit() { return { environmentId, environmentInstanceId: identity.environmentInstanceId,
                            deploymentId: `observer-${serverId}-${environmentId}`, machineId: 'machine-a', installationId: 'installation-a',
                            deploymentRoot: identity.deploymentRoot, artifactDirectory: join(root, 'artifacts', serverId, environmentId),
                            definition: { kind: 'stored' as const, contentRevision: 1, document,
                                composeDigest: `sha256:${createHash('sha256').update(document).digest('hex')}`, services: ['web'], profiles: [] },
                            async assertCurrent() {} }; } });
                    const release = await materializer.materialize({ environmentId, deploymentId: `observer-${serverId}-${environmentId}` });
                    await release.commit();
                    const retainedRelay = serverId === 'home' && environmentId === environment.environment.id ? relay : undefined;
                    const handle = await mounted.registry.projectManagedServices.superviseProject({ kind: 'environment', serverId,
                        machineId: 'machine-a', environmentId, environmentInstanceId: release.environmentInstanceId,
                        deploymentId: release.deploymentId, release, composeService: 'web', serviceId: `${release.environmentInstanceId}/web`,
                        specIdentity: release.deploymentId, isCurrent: () => true, releaseObservation: async () => {}, nativeEffects: { keys: [] },
                        processSpec: { mode: { kind: 'native', observationOnly: true, builtinLifecycle: {
                            async inspect() { return { phase: 'running', readiness: 'not_reported', endpoint: null }; },
                            async stop() { observerStops++; return { status: 'stopped' }; },
                        } } },
                    });
                    if (retainedRelay) {
                        const custody = createServiceReferenceForwardCustody({ signal: new AbortController().signal,
                            async acquire() { throw new Error('The native telemetry forward was already acquired'); } });
                        custody.adopt({ host: retainedRelay.host, port: retainedRelay.port, observedPath: 'direct', close: retainedRelay.close });
                        custody.retain([handle.retirementSignal], undefined,
                            [{ kind: 'composeProject', dockerEndpoint: 's0-docker-engine', projectName: identity.projectName }]);
                        await custody.release();
                    }
                }
                await mounted.registry.projectManagedServices.superviseMachine({ serverId: 'home', machineId: 'machine-a',
                    watch: { v: 1, watchId: 'unrelated-watch', name: 'Keep watched service', adapter: { pluginId: 'example.native', localId: 'compose' },
                        nativeResourceId: 'unrelated-native', lifecyclePurpose: 'deployment' },
                    isCurrent: () => true, releaseObservation: async () => {}, lifecycle: {
                        async inspect() { return { phase: 'running', readiness: 'not_reported', endpoint: null }; },
                        async stop() { observerStops++; return { status: 'stopped' }; },
                    } });
            }
            const teardown = createOwnServerTeardownForHost({ ...host, ...headers, captureNativeSetup,
                ...(remote ? { machineId: 'controller-machine',
                    runtime: { ...host.runtime, async acquireTeardown() { throw new Error('Controller cannot acquire native target'); } },
                    async sendChild(job: DeploymentChildRpcV1, childContext: ActionExecutorContext) {
                        const parsed = DeploymentChildRpcV1Schema.parse(job);
                        if (parsed.kind === 'prepare' && parsed.actionId === 'deployments.teardown') return targetTeardown.executeNative(parsed, childContext);
                        if (parsed.kind !== 'teardown') throw new Error('Expected finite teardown child');
                        remoteJobs.push(`${parsed.step}:${parsed.mode}`);
                        if (parsed.machineId === 'machine-b') {
                            vi.mocked(installationStore.readInstallationIdentityIfExistsSync).mockReturnValue({ version: 1,
                                installationId: 'installation-b', createdAt: 1, publicKey: '', privateKey: '' });
                            try { return await secondTeardown.executeNative(parsed, childContext); }
                            finally { vi.mocked(installationStore.readInstallationIdentityIfExistsSync).mockReturnValue({ version: 1,
                                installationId: 'installation-a', createdAt: 1, publicKey: '', privateKey: '' }); }
                        }
                        return targetTeardown.executeNative(parsed, childContext);
                    } } : {}), async findReceipt() { return null; },
                async createCandidate(_environment, content) {
                    if (!reviewsVolumes) throw new Error('Receipt supplied at storage boundary');
                    receipt.content = DeploymentOwnServerContentV1Schema.parse(content);
                    return { contentArtifactId: receipt.deployment.contentArtifactId, contentHeaderVersion: 1, contentBodyVersion: 1 };
                } });
            if (adoptedBeforeDeploy || adoptedWrongEngine) {
                const input = { serverId: 'home', environmentId: environment.environment.id, targetLinkId: link.id, reason: 'manual' as const };
                const preview = await teardown.preview({ ...input, mode: 'preview' }, {});
                if (adoptedBeforeDeploy) {
                    expect(preview).toMatchObject({ ok: false, errorCode: 'unsupported_action', details: { reason: 'imported_workload' } });
                    expect(await teardown.prepare({ input: { ...input, expectedRevision: environment.environment.revision,
                        expectedTargetLinkRevision: link.revision, requestKey: receipt.deployment.requestKey, removeEnvironment: true },
                        context: {}, readWorkflowInvocation: async () => { throw new Error('Unexpected Workflow'); } }))
                        .toMatchObject({ ok: false, details: { reason: 'imported_workload' } });
                } else {
                    expect(preview).toMatchObject({ ok: false, errorCode: 'native_origin_changed' });
                    await expect(teardown.execute({ actionId: 'deployments.teardown', input: { ...input,
                        expectedRevision: environment.environment.revision, expectedTargetLinkRevision: link.revision,
                        requestKey: receipt.deployment.requestKey, contentArtifactId: receipt.deployment.contentArtifactId,
                        contentHeaderVersion: 1, contentBodyVersion: 1, removeEnvironment: true },
                        receipt: { ok: true, environmentId: environment.environment.id, revision: environment.environment.revision,
                            deploymentId: receipt.deployment.id, deploymentRevision: receipt.deployment.revision, state: receipt.deployment.state },
                        context: { operationAcceptance: { operationId: receipt.deployment.actionOperationId, accept() {} } } }))
                        .rejects.toMatchObject({ errorCode: 'native_origin_changed' });
                }
                expect(await docker!.readContainerIds('preexisting-compose-project')).toHaveLength(1);
                expect(await docker!.readNetworkIds()).toEqual(['owned-network', 'foreign-network']);
                expect(await docker!.readVolumeNames()).toEqual(['app_data', 'app_logs', 'foreign_data']);
                return;
            }
            if (reviewsVolumes) {
                expect(await teardown.preview({ serverId: 'home', environmentId: environment.environment.id,
                    targetLinkId: link.id, reason: 'manual', mode: 'preview' }, {})).toEqual({ ok: true, kind: 'preview',
                    ...(adopted ? { services: ['app'] } : {}),
                    volumes: [{ name: 'app_data', machineId: 'machine-a' }, { name: 'app_logs', machineId: 'machine-a' },
                        { name: 'a'.repeat(64), machineId: 'machine-a', anonymous: true }] });
                expect(privateHistoryOpens).toBeGreaterThan(0);
                expect(await docker!.readVolumeNames()).toEqual(['app_data', 'app_logs', ...(adoptedManaged ? ['external_data'] : []), 'foreign_data']);
                expect(await docker!.readAnonymousVolumeNames()).toEqual(['a'.repeat(64)]);
                expect(await docker!.readNetworkIds()).toEqual([...(adoptedManaged ? ['held-network', 'external-network'] : []),
                    'owned-network', 'foreign-network']);
                const prepared = await teardown.prepare({ readWorkflowInvocation: async () => { throw new Error('This teardown must not read a Workflow invocation'); }, input: { serverId: 'home', environmentId: environment.environment.id,
                    targetLinkId: link.id, reason: 'manual', requestKey: receipt.deployment.requestKey,
                    ...(adoptedManaged ? { expectedRevision: environment.environment.revision, expectedTargetLinkRevision: link.revision, removeEnvironment: true } : {}),
                    volumes: [{ machineId: 'machine-a', name: 'app_data', disposition: 'delete', confirmation: 'app_data' },
                        ...(!adopted ? [{ machineId: 'machine-a', name: 'app_logs', disposition: 'keep' as const }] : []),
                        { machineId: 'machine-a', name: 'a'.repeat(64), disposition: 'delete', confirmation: 'a'.repeat(64) }] }, context: {} });
                expect(prepared).toMatchObject({ preview: { removal: {
                    ...(adopted ? { placements: [{ machineId: 'machine-a', services: ['app'] }] } : {}), volumes: [
                    { name: 'postgres-data', machineId: 'machine-a', removed: true },
                    { name: 'logs', machineId: 'machine-a', removed: false },
                    { name: 'a'.repeat(64), machineId: 'machine-a', removed: true, anonymous: true },
                ] } } });
                if (!adopted) expect(mounted!.registry.projectManagedServices.listProjectServices()).toHaveLength(3);
                if (!('input' in prepared) || 'nothingDeployed' in prepared.input) throw new Error('Expected native volume preparation');
                expect(await teardown.admit(environment, link.id, receipt.content, prepared.input, {})).toBeNull();
                const forged = structuredClone(receipt.content);
                forged.teardown!.resources.find(resource => resource.id === 'app_data')!.id = 'foreign_data';
                expect(await teardown.admit(environment, link.id, forged, prepared.input, {})).toMatchObject({ ok: false });
            }
            const privateHistoryOpensBeforeEffect = privateHistoryOpens;
            const environmentReadsBeforeEffect = environmentReads;
            const request: DeploymentReceiptDispatchV1 = { actionId: 'deployments.teardown', input: {
                serverId: 'home', environmentId: environment.environment.id, targetLinkId: link.id,
                expectedRevision: environment.environment.revision, expectedTargetLinkRevision: link.revision,
                requestKey: receipt.deployment.requestKey, reason: 'manual', contentArtifactId: receipt.deployment.contentArtifactId,
                contentHeaderVersion: 1, contentBodyVersion: 1,
                ...(removesEnvironment ? { removeEnvironment: true as const } : {}),
                ...(reviewsVolumes ? { volumes: [{ machineId: 'machine-a', name: 'app_data', disposition: 'delete' as const, confirmation: 'app_data' },
                    ...(!adopted ? [{ machineId: 'machine-a', name: 'app_logs', disposition: 'keep' as const }] : []),
                    { machineId: 'machine-a', name: 'a'.repeat(64), disposition: 'delete' as const, confirmation: 'a'.repeat(64) }] } : {}) }, receipt: { ok: true,
                environmentId: environment.environment.id, revision: environment.environment.revision,
                deploymentId: receipt.deployment.id, deploymentRevision: receipt.deployment.revision, state: receipt.deployment.state },
                context: { operationAcceptance: { operationId: receipt.deployment.actionOperationId, accept() {} } } };
            const result = await teardown.execute(request);
            if (!adopted) expect.soft(privateHistoryOpens - privateHistoryOpensBeforeEffect).toBe(0);
            if (!remote) {
                expect.soft(environmentReads - environmentReadsBeforeEffect,
                    'Native teardown opens its Environment once per invocation').toBe(1);
            }
            if (adoptedManaged || adoptedTargetReplay || auditsImages || telemetryRelay || caddyPrimary || scenario === 'remote-already-absent' || scenario === 'remote-fleet-absent' || scenario === 'never-deployed' || scenario === 'remote-native' || scenario === 'remote-retry' || scenario === 'remote-unknown' || reconcile || scenario === 'remote-caddy') {
                expect(result, JSON.stringify(result)).toMatchObject({ ok: true, state: 'succeeded' });
                if (scenario === 'remote-fleet-absent') expect(receipt.content.teardown?.proofs.filter(proof => proof.step === 'removeTarget'))
                    .toMatchObject(link.members.map(({ machineId, installationId }) => ({ machineId, installationId, state: 'succeeded',
                        resources: [{ resourceId: environment.environment.id, disposition: 'absent' }] })));
                if (scenario === 'remote-retry' || reconcile || scenario === 'remote-unknown') expect(receipt.content.failure).toBeUndefined();
                expect(receipt.content.teardown?.proofs.find(proof => proof.step === 'removeTarget'))
                    .toMatchObject({ state: 'succeeded', ...(imageInUse ? { reason: 'image_removal_failed' }
                        : scenario === 'remote-already-absent' ? { reason: 'firewall_permit_removal_failed' } : {}),
                        resources: [{ resourceId: environment.environment.id, disposition: 'absent' },
                        ...(reviewsVolumes ? [{ resourceId: 'app_data', disposition: 'absent' },
                            { resourceId: 'app_logs', disposition: 'retained' }, { resourceId: 'a'.repeat(64), disposition: 'absent' }] : [])] });
                if (telemetryRelay) expect(receipt.content.teardown?.proofs.find(proof => proof.step === 'verify')).toMatchObject({
                    state: 'succeeded', resources: [{ resourceId: environment.environment.id, disposition: 'absent' }],
                });
            } else {
                const reason = scenario === 'remote-caddy-other-endpoint' ? 'network_removal_failed' : scenario === 'missing-tool' || scenario === 'other-link' ? 'plugin_exec_system_tool_unavailable'
                    : scenario === 'engine-unreachable' ? 'ECONNREFUSED' : scenario.endsWith('observation-denied') ? 'EACCES' : 'ENOSPC';
                expect(result, JSON.stringify(result)).toMatchObject({ ok: false, errorCode: scenario === 'remote-caddy-other-endpoint' ? 'deployment_failed' : 'outcome_unknown',
                    details: { step: 'removeTarget', reason },
                    ...(scenario === 'remote-caddy-other-endpoint' ? {} : { failureCause: { errorCode: reason } }) });
                expect(receipt.content.teardown?.proofs.find(proof => proof.step === 'removeTarget'))
                    .toMatchObject({ state: scenario === 'remote-caddy-other-endpoint' ? 'failed' : 'outcome_unknown', reason });
            }
            expect(firewallChanges).toEqual(sharesPrivately && scenario !== 'removal-denied' ? [{ machineId: 'machine-a',
                share: { environmentId: environment.environment.id, bindings: [] } }] : []);
            // The app is gone either way; what stays open is named beside that result.
            if (scenario === 'remote-already-absent') expect(result).toMatchObject({ ok: true,
                nativeCleanupWarnings: [{ machineId: 'machine-a', code: 'firewall_permit_removal_failed' }] });
            else if (result.ok && !imageInUse) expect(result).not.toHaveProperty('nativeCleanupWarnings');
            if (observesRetirement) {
                expect(mounted.registry.projectManagedServices.listProjectServices().map(handle =>
                    handle.kind === 'environment' ? `${handle.homeServerIdentityId}/${handle.environmentId}` : 'workspace')).toEqual(
                    [...(scenario === 'remote-observation-denied' || scenario === 'remote-caddy-other-endpoint'
                        ? [`srv_teardown_home/${environment.environment.id}`] : []),
                        'srv_teardown_home/unrelated-environment', `srv_other_teardown_home/${environment.environment.id}`]);
                expect(mounted.registry.projectManagedServices.listMachineServices().map(handle => handle.watch.watchId)).toEqual(['unrelated-watch']);
                expect(observerStops).toBe(0);
            }
            if (docker) {
                if (environmentRoot && emptyRelease && foreignEmptyDirectory) {
                    if (scenario === 'local-remove-environment') {
                        await expect(readdir(environmentRoot)).rejects.toMatchObject({ code: 'ENOENT' });
                    } else if (scenario === 'local-remove-with-promotion') {
                        await expect(readdir(emptyRelease)).rejects.toMatchObject({ code: 'ENOENT' });
                    } else if (imageInUse) {
                        await expect(readdir(emptyRelease)).rejects.toMatchObject({ code: 'ENOENT' });
                        await expect(readFile(keptSource!, 'utf8')).resolves.toBe('runtime bytes');
                    } else await expect(readdir(emptyRelease)).resolves.toEqual([]);
                    await expect(readdir(foreignEmptyDirectory)).resolves.toEqual([]);
                }
                for (const [name, path] of Object.entries(archives)) {
                    if (name === 'abandoned') await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' });
                    else await expect(readFile(path, 'utf8')).resolves.toMatch(/^archive /u);
                }
                if (retainedImages && foreignEnvironmentTag) {
                    for (const reference of Object.values(retainedImages)) {
                        const stored = await docker.readPruneReference(reference);
                        if (removesEnvironment && !imageInUse) expect(stored).toBeNull();
                        else expect(stored).toMatch(/^sha256:/);
                    }
                    expect(await docker.readPruneReference(foreignEnvironmentTag)).toMatch(/^sha256:/);
                    expect(await docker.readPruneReference('nginx:alpine')).toMatch(/^sha256:/);
                }
                if (reviewsVolumes) {
                    // The person selected the unnamed image data, so it is deleted with app_data; app_logs stays.
                    if (adoptedManaged || adoptedTargetReplay) {
                        expect(await docker.readContainerIds('preexisting-compose-project'),
                            'a service omitted from Happier’s activation must keep running').toHaveLength(adoptedManaged ? 1 : 0);
                        expect(await docker.readContainerIds('preexisting-compose-project-other')).toHaveLength(1);
                    }
                    expect(await docker.readVolumeNames()).toEqual(['app_logs', ...(adoptedManaged ? ['external_data'] : []), 'foreign_data']);
                    expect(await docker.readAnonymousVolumeNames()).toEqual([]);
                }
                if (afterTunnelRetirement) expect(await docker.readVolumeNames()).toEqual([]);
                expect(remoteJobs).toEqual(!remote ? [] : scenario === 'remote-already-absent' || reconcile || afterTunnelRetirement
                    ? ['removeTarget:observe', 'verify:observe'] : scenario === 'remote-fleet-absent'
                        ? ['removeTarget:observe', 'verify:observe', 'removeTarget:observe', 'verify:observe'] : scenario === 'remote-caddy-other-endpoint'
                        ? ['removeTarget:observe', 'removeTarget:execute'] : ['removeTarget:observe', 'removeTarget:execute', 'verify:observe']);
                expect(await docker.readNetworkIds()).toEqual(caddyPrimary || scenario === 'remote-caddy-other-endpoint'
                    ? ['owned-network', 'foreign-network'] : scenario === 'local-native'
                        ? ['other-lineage-network', 'other-environment-network', 'foreign-network']
                        : [...(adoptedManaged ? ['held-network', 'external-network'] : []), 'foreign-network']);
                if (relay) await expect(docker.readPrivateRelaySocketPath(relay.host)).rejects.toThrow('fixture_private_relay_missing');
                if (caddy) {
                    expect(await docker.readNativeCaddyAttachments()).toEqual({ containerId: caddyId, networkIds: caddyPrimary ? ['owned-network', 'foreign-network'] : ['foreign-network'] });
                    expect(await docker.readNetworkEndpoints('foreign-network')).toEqual([caddyId]);
                    if (caddyPrimary) expect(await docker.readNetworkEndpoints('owned-network')).toEqual([caddyId]);
                    if (scenario === 'remote-caddy-other-endpoint') {
                        expect(await docker.readNetworkEndpoints('owned-network')).toEqual(['unrelated-endpoint']);
                    }
                }
            }
            if (adoptedTargetReplay) {
                // Home clears the active deployment only after it accepts the signed removal proof.
                delete link.activeDeploymentId;
                link.revision++;
                await docker!.setPruneEngineId('another-docker-engine');
                expect(await teardown.execute(request, environment, receipt)).toMatchObject({ ok: true, state: 'succeeded' });
                expect(await docker!.readContainerIds('preexisting-compose-project-other')).toHaveLength(1);
            }
            expect(JSON.stringify({ result, receipt })).not.toContain('PRIVATE_SENTINEL');
            expect(JSON.stringify({ result, receipt })).not.toContain('private-command-output');
        } finally {
            try { await mounted?.dispose(); } finally { await relay?.close(); }
            Reflect.set(configuration, 'happyHomeDir', originalHome);
            vi.restoreAllMocks();
            vi.unstubAllEnvs();
            await rm(root, { recursive: true, force: true });
        }
    });

it.skipIf(process.platform === 'win32')('bounds docker ps and network ls spawns across many historical deployments while isolating exact project labels', async () => {
    const root = await mkdtemp(join(tmpdir(), 'happier-teardown-bounded-'));
    const originalHome = configuration.happyHomeDir;
    const environment = createDeploymentEnvironmentDetailV1();
    const link = environment.targetLinks[0].targetLink;
    link.machines = ['machine-a'];
    link.members = [{ machineId: 'machine-a', installationId: 'installation-a', state: 'active' }];
    const activeDeploymentId = 'deploy-active';
    link.activeDeploymentId = activeDeploymentId;
    const historicalReceipts = Array.from({ length: 20 }, (_, index) => {
        const row = createDeploymentReceiptDetailV1();
        row.deployment.id = `deploy-hist-${index}`;
        row.deployment.environmentId = environment.environment.id;
        row.deployment.targetLinkId = link.id;
        row.deployment.state = 'succeeded';
        return row;
    });
    const receipt = createDeploymentReceiptDetailV1();
    receipt.deployment.id = 'teardown-bounded';
    receipt.deployment.operation = 'teardown';
    receipt.deployment.state = 'running';
    receipt.deployment.environmentId = environment.environment.id;
    receipt.deployment.targetLinkId = link.id;
    receipt.content.teardown = {
        reason: 'manual',
        targetLinkRevision: link.revision,
        machines: [{ machineId: 'machine-a', installationId: 'installation-a' }],
        resources: [{ id: environment.environment.id, kind: 'workload', machineId: 'machine-a', ownership: 'owned', disposition: 'remove' }],
        proofs: [],
    };
    const settings = await persistence.readSettings();
    vi.spyOn(persistence, 'readSettingsWithServerProfileObservations').mockResolvedValue({ ...settings, servers: { home: {
        id: 'home', name: 'Home', serverUrl: 'https://teardown-home.test', webappUrl: 'https://teardown-home.test',
        createdAt: 1, updatedAt: 1, homeConnectionDescriptorAuthority: 'exact',
        homeConnectionDescriptor: HomeConnectionDescriptorV1Schema.parse({ v: 1, homeServerIdentityId: 'srv_teardown_home',
            canonicalServerUrl: 'https://teardown-home.test', revision: 1,
            endpoints: [{ kind: 'https', url: 'https://teardown-home.test' }] }),
    } } });
    vi.spyOn(installationStore, 'readOrCreateInstallationXWingSeed').mockImplementation(readMachineSecretGrantTestSeedForIdentity);
    vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue({ version: 1,
        installationId: 'installation-a', createdAt: 1, publicKey: '', privateKey: '' });
    let mounted: Awaited<ReturnType<typeof createAdmittedPluginRuntimeFixture>> | undefined;
    try {
        Reflect.set(configuration, 'happyHomeDir', root);
        mounted = await createAdmittedPluginRuntimeFixture({ happyHomeDir: root, runtimeOptions: { pluginIds: [] } });
        const tools = join(root, 'tools');
        const docker = await createOwnServerDockerBoundary(tools);
        vi.stubEnv('PATH', `${tools}${delimiter}${process.env.PATH ?? ''}`);
        const identity = await resolveOwnServerDeploymentIdentityForHost({ happierHomeDir: root,
            serverId: 'home', environmentId: environment.environment.id });
        await mkdir(identity.deploymentRoot, { recursive: true });
        const historicalProject = resolveNativeComposeCandidateProjectName(identity.projectName, 'deploy-hist-5');
        const anonymousVolume = 'b'.repeat(64);
        await docker.seedComposeGeneration(historicalProject, undefined, [anonymousVolume]);
        await docker.seedNetwork('owned-hist-net', historicalProject);
        await docker.seedNetwork('foreign-net', 'unrelated-foreign-project');
        const nativeRuntime = createOwnServerDeploymentRuntimeForHost({ credentials: { token: 'test-token', encryption: null },
            serverId: 'home', serverHttpBaseUrl: 'https://teardown-home.test', machineId: 'machine-a',
            resolveRequesterIdentity: async () => ({ kind: 'unknown', reason: 'requester_authority_unavailable' }),
            async acquirePluginRuntimeRegistryLease() {
                const lease = mounted?.controller.tryAcquireRuntimeRegistry();
                if (!lease) throw new Error('Installed runtime unavailable');
                return lease;
            } });
        const teardown = createOwnServerTeardownForHost({
            serverId: 'home', machineId: 'machine-a',
            credentials: { token: 'test-token', encryption: null }, serverHttpBaseUrl: 'https://teardown-home.test',
            runtime: nativeRuntime,
            async readEnvironment() { return environment; },
            async *readBuildHistory() { yield* historicalReceipts; },
            async *readHistoryHeaders() { for (const history of historicalReceipts) yield history.deployment; },
            async readReceipt() { return receipt; },
            async writeTransition() { return { ok: true as const, environmentId: environment.environment.id,
                revision: environment.environment.revision, deploymentId: receipt.deployment.id,
                deploymentRevision: receipt.deployment.revision + 1, state: 'succeeded' as const }; },
            async findReceipt() { return null; },
            async createCandidate() { throw new Error('Unused'); },
        });
        const preview = await teardown.preview({ serverId: 'home', environmentId: environment.environment.id,
            targetLinkId: link.id, reason: 'manual', mode: 'preview' }, {});
        expect(preview).toEqual({ ok: true, kind: 'preview', volumes: [
            { name: anonymousVolume, machineId: 'machine-a', anonymous: true },
        ] });
        const previewInvocations = await docker.readInvocations();
        expect(previewInvocations.filter(call => call.args[0] === 'ps')).toHaveLength(1);
        const job = DeploymentChildRpcV1Schema.parse({
            v: 1, kind: 'teardown', actionId: 'deployments.teardown', mode: 'execute', step: 'removeTarget',
            machineId: 'machine-a', installationId: 'installation-a',
            deploymentId: receipt.deployment.id, actionOperationId: receipt.deployment.actionOperationId,
            input: { serverId: 'home', environmentId: environment.environment.id, targetLinkId: link.id,
                expectedRevision: environment.environment.revision, expectedTargetLinkRevision: link.revision,
                requestKey: receipt.deployment.requestKey, reason: 'manual',
                contentArtifactId: receipt.deployment.contentArtifactId,
                contentHeaderVersion: receipt.deployment.contentHeaderVersion,
                contentBodyVersion: receipt.deployment.contentBodyVersion },
        });
        if (job.kind !== 'teardown') throw new Error('Expected teardown child job');
        const outcome = await teardown.executeNative(job, {});
        expect(outcome).toMatchObject({ kind: 'proved' });
        expect(await docker.readContainerIds(historicalProject)).toEqual([]);
        expect(await docker.readAnonymousVolumeNames()).toEqual([anonymousVolume]);
        expect(await docker.readNetworkIds()).toEqual(['foreign-net']);
        const invocations = (await docker.readInvocations()).slice(previewInvocations.length);
        const listingSpawns = invocations.filter(call =>
            call.args[0] === 'ps' || (call.args[0] === 'network' && call.args[1] === 'ls'));
        // Bounded label-filtered queries must not scale O(H) with 20 historical deployments.
        expect(listingSpawns.length).toBeLessThanOrEqual(12);
    } finally {
        await mounted?.dispose();
        Reflect.set(configuration, 'happyHomeDir', originalHome);
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
        await rm(root, { recursive: true, force: true });
    }
});
