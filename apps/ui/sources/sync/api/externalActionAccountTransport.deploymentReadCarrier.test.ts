import { installationRecipientAnswerFixture, installationXWingFixture } from '../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import nacl from 'tweetnacl';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { ExternalActionExecutionAuthorizationRequestV1Schema, ExternalActionRequestEnvelopeV1Schema, ExternalActionRequestEnvelopeV2Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { openExternalActionRequestV2, prepareExternalActionResponseV2 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { projectExternalActionMachineRuntimeDemandV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { openExternalActionInvocationTransportKeyV1, openExternalActionRequesterAccountContextV1, openManagedControllerActionCodecV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { projectDeploymentReadAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { DATABASE_DESCRIBE_ACTION_ID_V1, DATABASE_PLUGIN_ID_V1, DATABASE_STATEMENT_RUN_ACTION_ID_V1, DATABASE_TARGETS_LIST_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { createDatabaseDescriptorV1Fixture } from '@happier-dev/database-protocol/testing/v1';
import { createMachineFixture, createMachineMetadataFixture, createMachineReadBatchResponseFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createAccountEncryptionCurrentnessFixtureForCredentials } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { MACHINE_ACCESS_CLASS_HTTP_HEADER_V1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { admitAccountWritePolicy, sealAccountScopedBlobCiphertext } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { createPluginPagePlacementFixture } from '@/dev/testkit/fixtures/pluginPageProjectionFixture';
import { buildQualifiedPluginContributionKey, qualifyPluginContributionReferenceV1 } from '@happier-dev/protocol/plugins/contribution-identity';
import { installRealActionExecutorModuleLoader } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { projectNativeJsonValueForTransport } from '@happier-dev/protocol/json/strictJsonValue';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';

vi.mock('@/modal', async () => {
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    return createModalModuleMock({ confirmResult: true }).module;
});

const homes = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(homes);

const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
const { machinePluginStructuredMessageActionExecute } = await import('@/sync/ops/machineContributionRegistryProjection');
const { executeOriginalAccountMachineAction, readCurrentOwnActionMachine } = await import('./externalActionAccountTransport');

describe('UI executeOriginalAccountMachineAction Link-only Guest deployment read carrier', () => {
    const serverIdentityId = 'srv_ui_link_guest';
    const guestAccountId = 'guest-ui';
    const ownerAccountId = 'owner-ui';
    const hostMachineId = 'controller-ui-1';
    const installationId = 'inst-ui-controller-1';
    let serverId: string;
    let account: Awaited<ReturnType<typeof captureLazyActionAccountContext>> | null = null;

    beforeEach(async () => {
        await homes.reset();
        serverId = await homes.addHome({
            name: 'UI Link Guest Home',
            serverUrl: 'https://ui-link-guest.test',
            serverIdentityId,
            accountId: guestAccountId,
            accountEncryptionMode: 'plain',
            currentAccount: true,
            active: false,
        });
        account = await captureLazyActionAccountContext(serverId);
    });

    afterEach(async () => {
        account?.dispose();
        account = null;
        await homes.reset();
    });

    function makeDatabaseStatementInput() {
        const action = parseQualifiedPluginActionId(DATABASE_STATEMENT_RUN_ACTION_ID_V1)!;
        return {
            action,
            input: {
                target: {
                    kind: 'managed_deployment' as const,
                    environment: { serverId: serverIdentityId, projectSourceId: 'source-1', environmentId: 'env-1' },
                    targetLinkId: 'link-data-1',
                    contribution: { pluginId: 'happier.neon', contributionId: 'database' },
                    platformProjectId: 'proj-1',
                    branchId: 'main',
                    database: 'neondb',
                },
                statement: 'SELECT 1',
                mode: 'read' as const,
            },
        };
    }

    function relayRead(
        req: ReturnType<typeof ExternalActionExecutionAuthorizationRequestV1Schema.parse>,
        daemonSignKey: nacl.SignKeyPair,
        result: unknown,
        restricted = true,
        reviewRequired?: boolean,
    ) {
        const authorization = req.executionAuthorization!;
        const recipient = {
            authorization, machineId: hostMachineId, installationId, serverIdentityId,
            installationXWing: installationXWingFixture(daemonSignKey.secretKey),
        };
        expect(authorization.installationRecipient).toBeUndefined();
        const signIn = openExternalActionRequesterAccountContextV1({ ...recipient, purpose: { kind: 'external_action' }, includeInvocation: true });
        const controller = openManagedControllerActionCodecV1({ ...recipient, includeInvocation: true });
        expect(Boolean(signIn)).toBe(!restricted);
        const material = restricted ? controller?.material : openExternalActionInvocationTransportKeyV1(recipient);
        if (!material) throw new Error('Expected the one-use key of this call');
        if (restricted) expect(authorization.invocationTransportKey).toBeUndefined();
        if (authorization.binding.actionId === 'action.invoke') {
            expect((controller ?? signIn)?.invocation?.requesterPolicy?.actionChoices).toBeDefined();
        }
        const request = ExternalActionRequestEnvelopeV2Schema.parse(req.envelope);
        if (!('authentication' in authorization.binding)) throw new Error('Expected a signed-in person');
        const { actionId, authentication, accountId, requestId, target } = authorization.binding;
        const binding = { serverIdentityId, actionId, authentication, accountId, requestId, target };
        const opened = openExternalActionRequestV2({
            projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1,
            envelope: request, material, binding,
        });
        expect(opened).not.toBeNull();
        const { response } = prepareExternalActionResponseV2({
            binding, material, request, executedMachineId: hostMachineId,
            execution: reviewRequired ? {
                ok: false, errorCode: 'action_interactive_review_required', error: 'action_interactive_review_required',
                details: { reviewDigest: 'a'.repeat(43), review: { actionArgs: opened?.input, preview: { summary: 'Write to the selected database' } } },
                effectAttempted: false,
            } : { ok: true, result }, randomBytes: nacl.randomBytes,
        });
        return { opened, response, confirmation: (controller ?? signIn)?.invocation?.presentUserConfirmation };
    }

    it.each([
        ['Restricted console statement', DATABASE_STATEMENT_RUN_ACTION_ID_V1, true],
        ['Restricted mounted Data list without an installation pin', DATABASE_TARGETS_LIST_ACTION_ID_V1, true],
        ['Full console statement absent from Machine inventory', DATABASE_STATEMENT_RUN_ACTION_ID_V1, false],
        ['Restricted own Console statement', DATABASE_STATEMENT_RUN_ACTION_ID_V1, true, true],
        ['Full own Console statement', DATABASE_STATEMENT_RUN_ACTION_ID_V1, false, true],
    ] as const)('%s uses a one-use request and response and carries a sign-in only for Full', async (_label, actionId, restricted, own?: boolean) => {
        const daemonSignKey = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(9));
        const statement = makeDatabaseStatementInput();
        const mounted = actionId === DATABASE_TARGETS_LIST_ACTION_ID_V1;
        const input = mounted ? {
            action: parseQualifiedPluginActionId(actionId)!,
            input: { scope: { kind: 'environment', environment: statement.input.target.environment } },
        } : statement;
        const response = mounted ? { targets: [] } : { rows: [[1]] };
        const expectedAdmission = projectDeploymentReadAdmissionV1('action.invoke', input);
        const requestId = 'req-ui-link-guest-1';
        expect(expectedAdmission).toBeDefined();
        let mintCalls = 0;
        let relayCalls = 0;

        homes.answer(serverId, `/v1/machines/${hostMachineId}`, { status: 404, body: { error: 'machine_not_found' } });
        homes.answer(serverId, '/v1/machines', { body: { machines: [] } });
        if (own) {
            const row = { ...createPlainMachineRowFixture({ id: hostMachineId, accountId: guestAccountId }),
                accessClass: restricted ? 'restricted' : 'full', installationId, installationPublicKey: encodeBase64(daemonSignKey.publicKey, 'base64'),
                access: { custodian: { accountId: guestAccountId, displayName: 'Owner' }, role: 'manage',
                    resourceMode: 'plain', accessState: 'ready' },
            };
            homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async body => ({
                body: await createMachineReadBatchResponseFixture(body, id => id === hostMachineId ? row : null).json(),
            }) });
            homes.answer(serverId, `/v1/machines/${hostMachineId}`, { body: { machine: row } });
        }
        homes.answer(serverId, '/v1/actions/action.invoke/execution-authorization', {
            select: body => {
                mintCalls += 1;
                const req = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
                return {
                    status: 200,
                    body: {
                        v: 1,
                        token: 'ui-home-signed-link-carrier-token',
                        binding: {
                            serverIdentityId,
                            accountId: guestAccountId,
                            authentication: { kind: 'account', tokenEpoch: 0 },
                            actionId: 'action.invoke',
                            contributedActionId: actionId,
                            requestId,
                            target: { kind: 'machine', machineId: hostMachineId },
                            machineId: hostMachineId,
                            custodianAccountId: own ? guestAccountId : ownerAccountId,
                            installationId,
                            accountEncryptionMode: 'plain',
                            admittedMachineRole: own ? 'manage' : 'use',
                            ...(restricted ? { restrictedTarget: true } : {}),
                            deploymentReadAdmission: expectedAdmission,
                            requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(req.envelope),
                        },
                        installationRecipient: installationRecipientAnswerFixture(daemonSignKey, installationId),
                    },
                };
            },
        });
        homes.answer(serverId, '/v1/actions/action.invoke', {
            select: body => {
                relayCalls += 1;
                const req = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
                if (own && !restricted) {
                    const request = ExternalActionRequestEnvelopeV1Schema.parse(req.envelope);
                    expect(request.input).toEqual(input);
                    return { body: { v: 1, actionId: 'action.invoke', requestId, execution: { ok: true, result: response } } };
                }
                const sealed = relayRead(req, daemonSignKey, response, restricted);
                expect(sealed.opened).toMatchObject({ input });
                return { status: 200, body: sealed.response };
            },
        });

        const result = mounted
            ? await machinePluginStructuredMessageActionExecute(hostMachineId, {
                serverId, requestId, executionSurface: 'ui', qualifiedActionId: buildQualifiedPluginContributionKey(input.action),
                input: input.input,
            })
            : await executeOriginalAccountMachineAction({
                account: account!, actionId: 'action.invoke', requestId, machineId: hostMachineId, input,
                ...(own ? { authority: 'present_user', invocation: { caller: { kind: 'host' }, surface: 'ui', authority: 'present_user' } } : {}),
            });

        expect(result).toEqual(mounted
            ? { supported: true, result: { ok: true, result: response } }
            : { ok: true, result: response });
        expect(mintCalls).toBe(1);
        expect(relayCalls).toBe(1);
    });

    it.each([
        { name: 'a plain Console read from Home', accountMode: 'plain', fromCurrentRow: false, buildLog: false, withInvocation: true },
        { name: 'an encrypted Console read from the current row', accountMode: 'e2ee', fromCurrentRow: true, buildLog: false, withInvocation: true },
        { name: 'an encrypted exact build-log read without invocation', accountMode: 'e2ee', fromCurrentRow: false, buildLog: true, withInvocation: false },
        { name: 'an encrypted exact build-log read with invocation', accountMode: 'e2ee', fromCurrentRow: false, buildLog: true, withInvocation: true },
    ] as const)('opens $name on the owner’s Restricted computer', async ({ accountMode, fromCurrentRow, buildLog, withInvocation }) => {
        const { deleteServerFeaturesSnapshot, primeServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
        const { storage } = await import('@/sync/domains/state/storageStore');
        const secret = new Uint8Array(32).fill(23);
        if (accountMode === 'e2ee') {
            const credentials = { token: account!.credentials.token, secret: encodeBase64(secret, 'base64url') };
            account!.dispose();
            serverId = await homes.addHome({
                name: 'Encrypted Link Home', serverUrl: 'https://encrypted-ui-link.test', serverIdentityId,
                accountId: guestAccountId, accountEncryptionMode: 'e2ee', currentAccount: true, active: false, credentials,
            });
            homes.answer(serverId, '/v1/account/encryption/currentness', { body: {
                ...createAccountEncryptionCurrentnessFixtureForCredentials(credentials), accountScopedWriteV2At: 1,
            } });
            homes.answer(serverId, '/v2/account/settings', { body: { version: 1, content: { t: 'encrypted',
                c: sealAccountScopedBlobCiphertext({ kind: 'account_settings', randomBytes: nacl.randomBytes,
                    writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }),
                    material: { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(secret) }, payload: {} }),
            } } });
            account = await captureLazyActionAccountContext(serverId);
        }
        const daemonSignKey = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(9));
        const installationPublicKey = encodeBase64(daemonSignKey.publicKey, 'base64');
        const access = { custodian: { accountId: guestAccountId, displayName: 'Owner' }, role: 'manage' as const,
            resourceMode: accountMode, accessState: 'ready' as const };
        const row = { ...createPlainMachineRowFixture({ id: hostMachineId, accountId: guestAccountId }),
            installationId, installationPublicKey, access };
        const priorStorage = storage.getState();
        onTestFinished(() => storage.setState(priorStorage, true));
        const opened = createMachineFixture({ id: hostMachineId, kind: 'persistent', access, storageMode: accountMode,
            installationId, installationPublicKey,
            metadata: createMachineMetadataFixture({ installationPublicKey: encodeBase64(daemonSignKey.publicKey, 'base64url') }) });
        storage.setState({ profileScope: account!.accountLifetime.scope, machines: { [hostMachineId]: opened },
            machineListByServerId: fromCurrentRow ? { [serverIdentityId]: [opened] } : {},
            machineListStatusByServerId: fromCurrentRow ? { [serverIdentityId]: 'idle' } : {},
        });
        if (fromCurrentRow) expect(readCurrentOwnActionMachine(account!, hostMachineId)).toMatchObject({ access, installationId });

        const features = createRootLayoutFeaturesResponse({
            features: { machines: { enabled: true, accessClassRead: { enabled: true } } },
            capabilities: { serverIdentity: { serverIdentityId } },
        });
        homes.answer(serverId, '/v1/features', { body: features });
        homes.answer(serverId, '/v1/features/authenticated', { body: features });
        if (buildLog) primeServerFeaturesSnapshot({ serverId, snapshot: { status: 'ready', features } });
        else deleteServerFeaturesSnapshot({ serverId });
        const machineReads: Array<string | null> = [];
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async (body, { init }) => {
            const header = new Headers(init?.headers).get(MACHINE_ACCESS_CLASS_HTTP_HEADER_V1);
            machineReads.push(header);
            return { body: await createMachineReadBatchResponseFixture(body, id => id === hostMachineId
                ? { ...row, ...(header === '1' ? { accessClass: 'restricted' as const } : {}) } : null).json() };
        } });
        const actionId = buildLog ? 'deployments.logs.read' : 'action.invoke';
        const place = { environmentId: 'environment', deploymentId: 'deployment', targetLinkId: 'link',
            machineId: hostMachineId, installationId, kind: 'build' as const };
        const input = buildLog ? { serverId: serverIdentityId, ...place, tail: true } : makeDatabaseStatementInput();
        const response = buildLog ? { ok: true, ...place, logs: { kind: 'page', page: {
            sourceRevision: 'stage-log', text: 'stage output', nextCursor: null, truncated: false,
        } } } : { rows: [[1]] };
        const requestId = 'owned-restricted-read';
        const path = `/v1/actions/${actionId}`;
        homes.answer(serverId, `${path}/execution-authorization`, { select: body => {
            const req = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            return { body: { v: 1, token: 'owned-restricted-proof', binding: {
                serverIdentityId, accountId: guestAccountId, custodianAccountId: guestAccountId,
                authentication: { kind: 'account', tokenEpoch: 0 }, actionId, requestId, accountEncryptionMode: accountMode,
                ...(!buildLog ? { contributedActionId: DATABASE_STATEMENT_RUN_ACTION_ID_V1 } : {}),
                admittedMachineRole: 'manage', machineId: hostMachineId, installationId,
                target: { kind: 'machine', machineId: hostMachineId }, restrictedTarget: true,
                deploymentReadAdmission: projectDeploymentReadAdmissionV1(actionId, input),
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(req.envelope),
            }, installationRecipient: installationRecipientAnswerFixture(daemonSignKey, installationId) } };
        } });
        homes.answer(serverId, path, { select: body => {
            const req = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
            const sealed = relayRead(req, daemonSignKey, response);
            expect(sealed.opened).toMatchObject({ input });
            return { body: sealed.response };
        } });
        await expect(executeOriginalAccountMachineAction({ account: account!, actionId, requestId, machineId: hostMachineId,
            input, authority: 'present_user',
            ...(withInvocation ? { invocation: { caller: { kind: 'host' }, surface: 'ui', authority: 'present_user' } } : {}),
        })).resolves.toEqual({ ok: true, result: response });
        expect(machineReads[0]).toBe(fromCurrentRow || buildLog ? '1' : null);
        expect(machineReads).toContain('1');
        if (buildLog) expect(homes.requestsFor('/v1/features')).toHaveLength(0);
    });

    it.each([
        { name: 'Link guest View', edit: false, loseWriteReply: false },
        { name: 'Link guest Edit without Full', edit: true, loseWriteReply: false },
        { name: 'Link guest Edit without Full when the write reply is lost', edit: true, loseWriteReply: true },
        { name: 'Link guest Edit without Full when the write needs review', edit: true, loseWriteReply: false, ask: true },
    ])('opens the mounted Console for $name', async ({ edit, loseWriteReply, ask }) => {
        await loadSyncSingletonForTests();
        const restoreActionLoader = await installRealActionExecutorModuleLoader();
        const { openEnvironmentWorkbenchPage } = await import('@happier-dev/plugins-database-workbench/navigation');
        const { createPluginPageOpenSurfaceHandler } = await import('@/components/plugins/pages/pluginPageNavigation');
        const { resolvePluginPages } = await import('@/components/plugins/pages/pluginPages');
        const { scopedHomeActionExecutor } = await import('@/sync/ops/actions/scopedHomeActionExecutor');
        const { createPluginSurfaceActionDispatchHandler } = await import('@/components/plugins/surfaces/pluginSurfaceActionDispatch');
        const { createPluginSurfaceActionControls } = await import('@/components/plugins/surfaces/pluginSurfaceActionControls');
        const daemonSignKey = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(11));
        const { action, input: { target } } = makeDatabaseStatementInput();
        const describeAction = parseQualifiedPluginActionId(DATABASE_DESCRIBE_ACTION_ID_V1)!;
        const environmentDatabaseTarget = { kind: 'deploymentEnvironment' as const, ...target.environment, controllerMachineId: hostMachineId };
        const scope = account!.accountLifetime.scope;
        const { Modal } = await import('@/modal');
        vi.mocked(Modal.show).mockClear();
        const hostAction = { execute: scopedHomeActionExecutor(scope), context: { serverId, expectedAccountId: guestAccountId } };
        const bootstrap = createPluginSurfaceActionDispatchHandler({
            pluginId: DATABASE_PLUGIN_ID_V1, contributionId: 'database-environment-workbench', environmentDatabaseTarget,
            // The App carries this page itself, as its placement below says.
            callerPageOrigin: { kind: 'account' }, hostAction, actionAccountLifetime: account!.accountLifetime, isCurrent: account!.accountLifetime.isCurrent,
        });
        const controls = createPluginSurfaceActionControls({
            pluginId: DATABASE_PLUGIN_ID_V1, surfaceId: 'environment-console', environmentDatabaseTarget, hostAction,
            signal: new AbortController().signal, captureCurrentBinding: () => account!.accountLifetime.isCurrent, isPageFromOwnComputer: () => true,
            isCurrent: account!.accountLifetime.isCurrent, canManageActions: () => false,
        });
        let reads = 0;
        let writes = 0;
        let reviews = 0;
        const descriptor = { ...createDatabaseDescriptorV1Fixture(), target, label: 'Shared database',
            placement: { serverId, accountId: ownerAccountId, machineId: hostMachineId, installationId } };
        const placement = { ...createPluginPagePlacementFixture({ pluginId: DATABASE_PLUGIN_ID_V1,
            localId: 'database-environment-workbench', title: 'Database', targetKind: 'deploymentEnvironment' }),
            hostAccountOrigin: { ...scope, custodyId: 'database-bundled', sourceCustody: { kind: 'bundled_first_party' as const,
                packagedRuntime: { kind: 'source_declaration' as const, packageName: '@happier-dev/plugins-database-workbench' } } } };
        const placements = [placement];
        const routes: string[] = [];
        const open = createPluginPageOpenSurfaceHandler({
            placements, target: environmentDatabaseTarget, accountLifetime: account!.accountLifetime,
            pages: resolvePluginPages({ placements, target: environmentDatabaseTarget }),
            navigate: route => { routes.push(route); }, stageLaunchInput: () => false,
        });
        homes.answer(serverId, `/v1/machines/${hostMachineId}`, { status: 404, body: { error: 'machine_not_found' } });
        homes.answer(serverId, '/v1/machines', { body: { machines: [] } });
        homes.answer(serverId, '/v1/actions/action.invoke/execution-authorization', {
            select: body => {
                const req = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
                const admission = req.envelope.v === 2
                    ? req.envelope.deploymentReadAdmission
                    : projectDeploymentReadAdmissionV1('action.invoke', ExternalActionRequestEnvelopeV1Schema.parse(req.envelope).input);
                if (!admission || !('databaseTarget' in admission)) throw new Error('expected a database admission');
                if (admission.targetLinkId !== target.targetLinkId || admission.environmentId !== target.environment.environmentId) {
                    return { status: 403, body: { error: 'credential_scope_denied' } };
                }
                return { body: {
                    v: 1, token: 'ui-home-signed-console-carrier',
                    binding: {
                        serverIdentityId, accountId: guestAccountId, authentication: { kind: 'account', tokenEpoch: 0 },
                        actionId: 'action.invoke', contributedActionId: admission.action.localId === describeAction.localId
                            ? DATABASE_DESCRIBE_ACTION_ID_V1 : DATABASE_STATEMENT_RUN_ACTION_ID_V1,
                        requestId: req.envelope.requestId, target: { kind: 'machine', machineId: hostMachineId },
                        machineId: hostMachineId, custodianAccountId: ownerAccountId, installationId,
                        accountEncryptionMode: 'plain', admittedMachineRole: 'use', restrictedTarget: true, deploymentReadAdmission: admission,
                        ...(admission.access === 'write' ? {
                            deploymentDatabaseAccess: {
                                summary: edit ? { canRead: true, canWrite: true }
                                    : { canRead: true, canWrite: false, reason: 'database_not_an_editor' },
                                agentLevel: 'read', policyEnvironmentId: admission.environmentId, policyRevision: 1,
                            },
                        } : {}),
                        requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(req.envelope),
                    },
                    installationRecipient: installationRecipientAnswerFixture(daemonSignKey, installationId),
                } };
            },
        });
        homes.answer(serverId, '/v1/actions/action.invoke', {
            select: body => {
                const req = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
                const admission = ExternalActionRequestEnvelopeV2Schema.parse(req.envelope).deploymentReadAdmission;
                if (!admission || !('databaseTarget' in admission)) throw new Error('expected a database admission');
                expect(admission.targetLinkId).toBe(target.targetLinkId);
                const needsReview = ask && admission.access === 'write' && reviews === 0;
                if (needsReview) reviews += 1;
                const result = admission.action.localId === describeAction.localId
                    ? { ok: true, operation: 'describe', descriptor }
                    : admission.access === 'write' ? needsReview ? undefined : { affectedRows: ++writes } : { rows: [[++reads]] };
                const { response, confirmation } = relayRead(req, daemonSignKey, result, true, needsReview);
                if (ask && admission.access === 'write' && !needsReview) expect(confirmation).toBeDefined();
                if (admission.access === 'write' && loseWriteReply) return { status: 502 };
                return { body: response };
            },
        });
        const press = (operands: unknown) => controls.commit({
            action, prepare: value => ({ input: projectNativeJsonValueForTransport(value) }), onSettled: outcome => outcome,
        }, operands);
        try {
            await expect(openEnvironmentWorkbenchPage({
                async openSurface(view, input, options) {
                    const result = await open({ destination: qualifyPluginContributionReferenceV1(view, DATABASE_PLUGIN_ID_V1),
                        input, subPath: options?.subPath });
                    expect(result).toEqual({ ok: true });
                },
            }, descriptor, { mode: 'console' })).resolves.toMatchObject({ status: 'opened' });
            const route = new URL(routes[0]!, 'https://workbench.test');
            expect(route.searchParams.get('deploymentEnvironment')).toBe(target.environment.environmentId);
            expect(route.searchParams.get('deploymentPluginPage')).toBe('database-environment-workbench');
            expect(route.searchParams.get('deploymentPluginPath')).toMatch(/^target\/[^/]+\/console$/);
            await expect(bootstrap({
                version: 1, requestId: 'console-describe', method: 'executeAction',
                surface: { pluginId: DATABASE_PLUGIN_ID_V1, contributionId: 'database-environment-workbench',
                    surfaceId: 'environment-console', placement: 'deploymentEnvironmentSurface', platform: 'web', channel: 'internal',
                    resourceScope: [], diagnostics: [] },
                payload: { action: describeAction, input: { operation: 'describe', target } },
            })).resolves.toMatchObject({ ok: true, descriptor });
            const read = { operation: 'statement.run', mode: 'read', target, statement: { sql: 'SELECT 1', parameters: [] } };
            await expect(press(read)).resolves.toMatchObject({ ok: true, result: { rows: [[1]] } });
            await expect(press({ ...read, target: { ...target, targetLinkId: 'sibling-link' } }))
                .resolves.toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
            await expect(press({ ...read, target: { ...target, environment: { ...target.environment, environmentId: 'other-env' } } }))
                .resolves.toMatchObject({ ok: false, errorCode: 'plugin_surface_action_projection_unavailable' });
            const outcome = await press({ operation: 'statement.run', mode: 'write', target, executionMode: 'transaction',
                statements: [{ sql: 'UPDATE test_rows SET active = 1', parameters: [] }] });
            const questions = vi.mocked(Modal.show).mock.calls.filter(([config]) =>
                config.chrome?.testID === 'actions.confirmation-review.modal');
            expect(questions, JSON.stringify(outcome)).toHaveLength(ask ? 1 : 0);
            if (loseWriteReply) expect(outcome).toMatchObject({ ok: false, errorCode: 'outcome_unknown' });
            else expect(outcome, JSON.stringify(outcome)).toMatchObject(edit ? { ok: true, result: { affectedRows: 1 } }
                : { ok: false, errorCode: 'database_not_an_editor', effectAttempted: false });
            expect(reads).toBe(1);
            expect(writes).toBe(edit ? 1 : 0);
        } finally {
            controls.dispose();
            restoreActionLoader();
        }
    });

    it('still refuses non-Link-carrier actions with access_denied when Machine read returns 404', async () => {
        let mintCalls = 0;
        homes.answer(serverId, `/v1/machines/${hostMachineId}`, { status: 404, body: { error: 'machine_not_found' } });
        homes.answer(serverId, '/v1/machines', { body: { machines: [] } });
        homes.answer(serverId, '/v1/actions/plugins.uninstall/execution-authorization', {
            select: () => {
                mintCalls += 1;
                return { status: 500, body: { error: 'should_not_mint' } };
            },
        });

        const result = await executeOriginalAccountMachineAction({
            account: account!,
            actionId: 'plugins.uninstall',
            requestId: 'req-ui-non-carrier-1',
            machineId: hostMachineId,
            input: { pluginId: 'example.plugin' },
        });

        expect(mintCalls).toBe(0);
        expect(result).toMatchObject({ ok: false, errorCode: 'access_denied', effectAttempted: false });
    });

    it('allows an Account automation to read the selected deployment status without sending a sign-in', async () => {
        const daemonSignKey = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(10));
        const actionId = 'deployments.health.current';
        const input = { serverId: serverIdentityId, environmentId: 'env-1', targetLinkId: 'link-data-1', machineId: hostMachineId };
        const expectedAdmission = projectDeploymentReadAdmissionV1(actionId, input);
        const requestId = 'req-ui-automation-status-1';
        const status = { freshness: 'current' };

        homes.answer(serverId, `/v1/machines/${hostMachineId}`, { status: 404, body: { error: 'machine_not_found' } });
        homes.answer(serverId, '/v1/machines', { body: { machines: [] } });
        homes.answer(serverId, `/v1/actions/${actionId}/execution-authorization`, {
            select: body => {
                const req = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
                return {
                    status: 200,
                    body: {
                        v: 1,
                        token: 'ui-home-signed-link-carrier-token',
                        binding: {
                            serverIdentityId,
                            accountId: guestAccountId,
                            authentication: { kind: 'account', tokenEpoch: 0 },
                            actionId,
                            requestId,
                            target: { kind: 'machine', machineId: hostMachineId },
                            machineId: hostMachineId,
                            custodianAccountId: ownerAccountId,
                            installationId,
                            accountEncryptionMode: 'plain',
                            admittedMachineRole: 'use',
                            restrictedTarget: true,
                            deploymentReadAdmission: expectedAdmission,
                            requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(req.envelope),
                        },
                        installationRecipient: installationRecipientAnswerFixture(daemonSignKey, installationId),
                    },
                };
            },
        });

        homes.answer(serverId, `/v1/actions/${actionId}`, {
            select: body => {
                const req = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
                const sealed = relayRead(req, daemonSignKey, status);
                expect(sealed.opened).toMatchObject({ input });
                return { body: sealed.response };
            },
        });

        const result = await executeOriginalAccountMachineAction({
            account: account!,
            actionId,
            requestId,
            machineId: hostMachineId,
            authority: 'account_automation',
            input,
        });

        expect(result).toEqual({ ok: true, result: status });
    });
});
