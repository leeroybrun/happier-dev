import { expect, it, onTestFinished, vi } from 'vitest';
import nacl from 'tweetnacl';
import { definePlugin } from '@happier-dev/plugin-sdk';
import { ACTION_INVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { DATABASE_DESCRIBE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { ExternalActionExecutionAuthorizationV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { DATABASE_CONNECTION_RESOURCE_ID_V1 } from '@happier-dev/protocol/databases/databaseResourceIdentityV1';
import { projectDeploymentReadAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';

import axios from '@/api/client/credentialAxios';
import { projectExternalActionRequesterHttpAuthorization } from '@/api/externalActionExecutionAuthorization';
import { retainVerifiedExternalActionRequester } from '@/daemon/agentIsolation/verifiedExternalActionRequester';
import * as installationStore from '@/daemon/identity/store';
import { loadInstalledPlugins } from '@/plugins/discovery/load/installed';
import { createResolvedContributionRegistry } from '@/plugins/projection/registry/createResolvedContributionRegistry';
import { projectLoadedPluginContributes } from '@/plugins/projection/registry/fullProjection';
import { createAuthoredAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { createDeferred } from '@/testkit/async/deferred';

it('reaches Home for a new connection through the second follow after the first follow closes', async () => {
    const serverId = 'home';
    const serverUrl = 'https://home.test';
    const machineId = 'machine';
    const requesterAccountId = 'viewer';
    const custodianAccountId = 'owner';
    const keyPair = nacl.sign.keyPair();
    const identity = {
        version: 1 as const, installationId: 'installation', createdAt: 1,
        publicKey: encodeBase64(keyPair.publicKey, 'base64url'),
        privateKey: encodeBase64(keyPair.secretKey, 'base64url'),
    };
    const installed = vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue(identity);
    const home = vi.spyOn(axios, 'request').mockResolvedValue({ status: 404, data: { ok: false, error: 'deployment_unavailable' } });
    onTestFinished(() => { home.mockRestore(); installed.mockRestore(); });

    const action = parseQualifiedPluginActionId(DATABASE_DESCRIBE_ACTION_ID_V1)!;
    const resourceId = DATABASE_CONNECTION_RESOURCE_ID_V1;
    const describe = { operation: 'describe', target: { kind: 'deployment_service',
        environment: { serverId, environmentId: 'environment', projectSourceId: 'source' },
        deploymentId: 'deployment', targetLinkId: 'link', serviceId: 'postgres', database: 'app' } } as const;
    const plugin = definePlugin({ id: action.pluginId, version: '0.0.0', entrypoints: { daemon: './daemon.mjs' },
        resources: { [resourceId]: {
            source: 'dynamic', kind: 'config', contentType: 'application/json', scope: 'surface', execution: { target: 'daemon' },
            runtime: {
                read: () => '{}', observe: () => ({ dispose() {} }),
                createProducer: ({ deploymentDatabases }) => ({
                    read: () => '{}', observe: () => ({ dispose() {} }), dispose() {},
                    async invoke() {
                        if (!deploymentDatabases) throw new Error('Missing deployment database services');
                        const { connection } = await deploymentDatabases.resolve(describe, 'read');
                        await connection.close();
                        return null;
                    },
                }),
            },
        } } });
    const fixture = await createAuthoredAdmittedPluginRuntimeFixture({ plugins: [{ manifest: plugin.manifest,
        files: { 'daemon.mjs': 'export function activate() {}' }, instantiateCommittedModule: () => ({ activate: plugin.activate }) }],
        async resolveContributes(happyHomeDir) { return createResolvedContributionRegistry(projectLoadedPluginContributes({
            loadResult: await loadInstalledPlugins({ happyHomeDir }), provenance: 'external' })); },
        runtimeOptions: { resolveCurrentMachineId: () => machineId,
            resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: serverId, machineId }),
            deploymentAccountExecution: { credentials: {
                token: `header.${Buffer.from(JSON.stringify({ sub: custodianAccountId })).toString('base64url')}.signature`, encryption: null },
                serverId, serverIdentityId: serverId, serverUrl, machineId, isCurrent: async () => true } },
    });
    const watches = fixture.registry.uiResourceWatches!;
    const occurrenceId = fixture.registry.readPluginOccurrenceId!(action.pluginId)!;
    const target = { kind: 'machine', machineId } as const;
    const deploymentReadAdmission = projectDeploymentReadAdmissionV1(ACTION_INVOKE_ACTION_ID_V1, { action, input: describe });
    const controllers: AbortController[] = [];
    const follows: Promise<unknown>[] = [];
    onTestFinished(async () => {
        for (const controller of controllers) controller.abort();
        await Promise.allSettled(follows);
        await fixture.dispose();
    });

    async function follow(subscriptionId: string) {
        const controller = new AbortController();
        controllers.push(controller);
        const { signal } = controller;
        // As the Action ingress does: the installation decides currentness, the RPC signal ends this one follow.
        const isInstallationCurrent = () => installationStore.readInstallationIdentityIfExistsSync()?.installationId === identity.installationId;
        const authorization = await projectExternalActionRequesterHttpAuthorization({
            authorization: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-admitted', binding: {
                actionId: ACTION_INVOKE_ACTION_ID_V1, accountId: requesterAccountId, authentication: { kind: 'account', tokenEpoch: 0 },
                target, machineId, installationId: identity.installationId, custodianAccountId, serverIdentityId: serverId,
                requestId: subscriptionId, requestEnvelopeDigest: 'a'.repeat(43), restrictedTarget: true,
                accountEncryptionMode: 'plain', deploymentReadAdmission,
                deploymentDatabaseAccess: { agentLevel: 'read', policyEnvironmentId: 'environment', policyRevision: 1,
                    summary: { canRead: true, canWrite: false, reason: 'database_not_an_editor' } },
            } }),
            serverId, serverIdentityId: serverId, serverHttpBaseUrl: serverUrl, target, installationId: identity.installationId,
            privateKey: identity.privateKey, isCurrent: async () => isInstallationCurrent(), rootAdmitted: true, signal,
        });
        if (!authorization) throw new Error('Missing admitted requester projection');
        const opened = createDeferred<void>();
        const completed = watches.open({ callerPluginId: action.pluginId, requesterAccountId, subscriptionId, resourceId,
            requesterContext: { approvalContext: { authority: 'present_user', signal,
                externalActionExecutionAuthorization: retainVerifiedExternalActionRequester({ authorization,
                    isCurrent: async () => !signal.aborted && isInstallationCurrent() }) } },
            context: { kind: 'surface', mountInstanceKey: 'same-database', launchInput: describe },
            followHost: { signal, async onOpen() { opened.resolve(); }, async onEvent() {} },
        });
        follows.push(completed);
        await Promise.race([opened.promise, completed]);
        return { controller, completed };
    }

    const first = await follow('first-tab');
    await follow('second-tab');
    const demand = () => watches.invokeDemand({ callerPluginId: action.pluginId, requesterAccountId, subscriptionId: 'second-tab',
        resourceId, occurrenceId, input: null });
    await expect(demand()).rejects.toMatchObject({ code: 'deployment_unavailable' });
    first.controller.abort();
    await first.completed;
    await expect(demand()).rejects.toMatchObject({ code: 'deployment_unavailable' });
    expect(home).toHaveBeenCalledTimes(2);
    // The longer lifetime still belongs to this installation only.
    installed.mockReturnValue({ ...identity, installationId: 'replaced' });
    await expect(demand()).rejects.toMatchObject({ code: 'authorityChanged' });
    expect(home).toHaveBeenCalledTimes(2);
});
