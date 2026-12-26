import { randomBytes, randomUUID } from 'node:crypto';
import { expect, it, onTestFinished } from 'vitest';
import { ActionApprovalRequestCreatedResultSchema, type ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ACCOUNT_API_TOKENS_CREATE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { ApprovalRequestPublicSettlementSchema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { ApprovalRequestGetResultV1Schema } from '@happier-dev/protocol/approvals/approvalRequestPublicRead';
import { ArtifactActionOutputSchemasV1 } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import { AccountApiTokensCreateActionOutputV1Schema, accountApiTokenLabelBindingV1, formatAccountApiTokenCredentialV1 } from '@happier-dev/protocol/auth/accountApiTokens';
import { wrapApiTokenEncryptionAccessV2 } from '@happier-dev/protocol/crypto/apiTokenEncryptionAccess';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { PRIVATE_LABEL_SEAL_RECIPIENT_CENSUS_PATH } from '@happier-dev/protocol/crypto/privateLabelRecipientCensusV1';
import { sealPrivateLabelV1 } from '@happier-dev/protocol/crypto/privateLabelV1';
import { deriveAccountXWingDraft11PublicKey } from '@happier-dev/protocol/crypto/xWingDraft11';
import { MachineAccessGrantsListResultV1Schema, MachineAccessMutationResultV1Schema } from '@happier-dev/protocol/machines/machineAccessV1';
import { ProjectSourcesReadOutputV1Schema, type ProjectSourcesUpdateInputV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { TeamMembershipV1Schema } from '@happier-dev/protocol/teams/membership';
import { TeamSummaryV1Schema } from '@happier-dev/protocol/teams/projections';
import { ProjectManifestV1Schema } from '@happier-dev/protocol/workspaces/projectSetup/projectManifestV1';
import tweetnacl from 'tweetnacl';

import { createCredentialedAccountArtifactStore } from '../../../../apps/cli/src/api/artifacts/accountArtifactStore';
import { runWithServerHttpBaseUrl } from '../../../../apps/cli/src/api/client/serverHttpBaseUrl';
import { dispatchOriginalAccountAction } from '../../../../apps/cli/src/api/externalActionExecutionAuthorization';
import { prepareCliPrivateLabel } from '../../../../apps/cli/src/api/privateLabels';
import { readAccountIdFromToken } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { createCliActionExecutorFromCredentials } from '../../../../apps/cli/src/session/actions/createCliActionExecutorFromCredentials';
import { connect } from '../../../sdk/src/index';
import { startProjectDaemonFixture, type ProjectDaemonFixture } from '../../src/testkit/daemon/projectDaemon';
import { createRunDirs } from '../../src/testkit/runDir';
import { addFriend, setUsername } from '../../src/testkit/socialFriends';

type TestAccount = Awaited<ReturnType<ProjectDaemonFixture['createAccount']>>;
const dirs = createRunDirs({ runLabel: 'core' });

function value(result: ActionExecuteResult) {
    if (!result.ok) throw new Error(`Action refused (${result.errorCode})`);
    return result.result;
}

function readSource(payload: unknown) {
    const result = ProjectSourcesReadOutputV1Schema.parse(payload);
    if (!result.ok) throw new Error(`Source refused (${result.error})`);
    return result;
}

async function mintRequesterToken(home: ProjectDaemonFixture, account: TestAccount, accountId: string, mode: 'plain' | 'e2ee') {
    const tokenId = randomUUID();
    const binding = accountApiTokenLabelBindingV1(tokenId);
    if (mode === 'plain') {
        const label = sealPrivateLabelV1({ mode: 'plain', binding, value: 'Approved Source test' });
        const issued = AccountApiTokensCreateActionOutputV1Schema.parse(value(await account.executeAsPerson(
            ACCOUNT_API_TOKENS_CREATE_ACTION_ID_V1, { tokenId, label },
        )));
        return { tokenId, token: issued.token };
    }
    const endpoint = home.actionServerApiUrl;
    const contentRoot = deriveAccountContentRootV2(account.auth.accountSigningSeed);
    const wrappingSecret = randomBytes(32);
    const lifetime = new AbortController();
    try {
        const contentPrivateKey = account.auth.accountMachineKey;
        const recipient = await deriveAccountXWingDraft11PublicKey(contentRoot);
        const context = { accountId, serverIdentityId: home.serverId,
            contentPublicKey: encodeBase64(tweetnacl.box.keyPair.fromSecretKey(contentPrivateKey).publicKey),
            accountXWingPublicKey: encodeBase64(recipient, 'base64url') };
        const [label, access] = await Promise.all([
            prepareCliPrivateLabel({ endpoint, token: account.auth.token, accountId, accountMode: 'e2ee', homeId: home.serverId,
                recipientCensusPath: PRIVATE_LABEL_SEAL_RECIPIENT_CENSUS_PATH, readXWingPublicKey: async () => recipient,
                binding, value: 'Approved Source test' }),
            wrapApiTokenEncryptionAccessV2({ context: { ...context, tokenId }, wrappingSecret, contentPrivateKey, contentRoot, randomBytes }),
        ]);
        const actionId = ACCOUNT_API_TOKENS_CREATE_ACTION_ID_V1;
        const executor = createCliActionExecutorFromCredentials({
            credentials: account.credentials,
            serverId: home.serverId,
            serverIdentityId: home.serverId,
            serverApiUrl: endpoint,
            pluginActionExecutionOwner: 'current_process',
            hostActionApprovalLifetime: { actionId, surface: 'cli', signal: lifetime.signal },
            onApprovalRequested: (artifactId, signal) =>
                account.executeAsPerson('approval.request.decide', { artifactId, decision: 'approve' }, { signal }),
        });
        const issued = AccountApiTokensCreateActionOutputV1Schema.parse(value(await executor.execute(
            actionId, { tokenId, label, encryption: { access } },
            { surface: 'cli', actionCaller: { kind: 'host' }, serverId: home.serverId, signal: lifetime.signal },
        )));
        return { tokenId, token: formatAccountApiTokenCredentialV1({ ...context, bearer: issued.token,
            wrappingSecret: encodeBase64(wrappingSecret, 'base64url') }) };
    } finally {
        lifetime.abort();
        contentRoot.fill(0);
        wrappingSecret.fill(0);
    }
}

it.each([
    { mode: 'e2ee', machineOwner: 'requester' },
    { mode: 'e2ee', machineOwner: 'custodian' },
    { mode: 'plain', machineOwner: 'custodian' },
] as const)('publishes the approved $mode Setup from the $machineOwner Machine using the member’s Account', async ({ mode, machineOwner }) => {
    const home = await startProjectDaemonFixture({
        testDir: dirs.testDir(`approved-team-source-attach-${mode}-${randomUUID()}`),
        dbProvider: 'sqlite', observeActionRequests: true, advertiseRequestObservationEndpoint: true,
        personActionSurface: 'coreAction', ...(mode === 'plain' ? { daemonAuthentication: 'existing-terminal' as const } : {}),
        ...(mode === 'plain' ? { serverEnv: {
            HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional',
            HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'plain',
        } } : {}),
    });
    onTestFinished(() => home.stop());
    const accountOptions = mode === 'plain' ? { encryptionMode: 'plain' as const } : undefined;
    const owner = await home.createAccount('source-team-owner', accountOptions);
    await home.claimHomeOwner(owner);
    const foreignEncryptedRequester = mode === 'e2ee' && machineOwner === 'custodian';
    const member = await home.createAccount('source-team-admin-member',
        foreignEncryptedRequester ? { encryption: 'predecessor' } : accountOptions);
    const ownerAccountId = readAccountIdFromToken(owner.auth.token);
    const memberAccountId = readAccountIdFromToken(member.auth.token);
    if (!ownerAccountId || !memberAccountId) throw new Error('Missing fixture Account id');
    expect(memberAccountId).not.toBe(ownerAccountId);
    const team = TeamSummaryV1Schema.parse(value(await owner.executeAsPerson('teams.create', { v: 1,
        name: 'Source attachment Team', initialOwnerAccountId: ownerAccountId, requestKey: randomUUID() })));
    const membership = TeamMembershipV1Schema.parse(value(await owner.executeAsPerson('teams.members.add', { v: 1,
        teamId: team.id, accountId: memberAccountId, role: 'admin', historyAccess: 'all_existing' })));
    expect(membership).toMatchObject({ accountId: memberAccountId, role: 'admin', status: 'active' });
    const created = readSource(value(await owner.executeAsPerson('projects.sources.create', {
        serverId: home.serverId, requestKey: randomUUID(), name: 'Team Source attachment', owner: { kind: 'team', teamId: team.id },
    }))).source;
    const address = { serverId: home.serverId, sourceId: created.id };
    const current = readSource(value(await member.executeAsPerson('projects.sources.read', address)));
    expect(current).toMatchObject({ canManage: true, source: { revision: created.revision } });
    expect(current.source.attachments ?? []).toHaveLength(0);

    const machine = await home.enrollDaemon(machineOwner === 'custodian' ? owner : member);
    if (machineOwner === 'custodian') {
        const homeUrl = home.server.baseUrl;
        await setUsername(homeUrl, owner.auth.token, 'source_attach_custodian');
        await setUsername(homeUrl, member.auth.token, 'source_attach_requester');
        await addFriend(homeUrl, owner.auth.token, memberAccountId);
        await addFriend(homeUrl, member.auth.token, ownerAccountId);
        const grant = MachineAccessMutationResultV1Schema.parse(value(await owner.executeAsPerson('machines.access.grant.set', {
            ...machine.target, principal: { kind: 'account', accountId: memberAccountId }, level: 'view', accessClass: 'full',
        })));
        expect(grant).toMatchObject({ kind: 'saved' });
        if (grant.kind === 'saved' && grant.readiness === 'key_pending') {
            expect(await owner.executeAsPerson('machines.access.prepareKeys', machine.target))
                .toMatchObject({ ok: true, result: { kind: 'prepared' } });
        }
        const accessResponse = await fetch(`${homeUrl}/v1/machines/${encodeURIComponent(machine.target.machineId)}/access`, {
            headers: { authorization: `Bearer ${member.auth.token}` },
        });
        expect(accessResponse.status).toBe(200);
        expect(MachineAccessGrantsListResultV1Schema.parse(await accessResponse.json())).toMatchObject({
            ownDirectGrant: true,
            access: { custodian: { accountId: ownerAccountId }, accessState: 'ready', resourceMode: mode, role: 'use' },
        });
    }
    const manifest = ProjectManifestV1Schema.parse({ version: 1,
        environmentVariables: [{ name: 'PC_APPROVED_SOURCE_VALUE', kind: 'config', required: true }] });
    const setupInput = { artifactId: randomUUID(), header: { title: 'Member Setup document', kind: 'project_setup.v1' },
        body: JSON.stringify({ kind: 'project_setup.v1', manifest }) };
    const setup = mode === 'plain' ? await runWithServerHttpBaseUrl(home.actionServerApiUrl, async () => {
        const store = createCredentialedAccountArtifactStore(member.credentials, { serverIdentityId: home.serverId });
        return await store.create(setupInput);
    }) : ArtifactActionOutputSchemasV1['artifact.create'].parse(value(await member.executeAsPerson('artifact.create', setupInput)));
    const localRead = ArtifactActionOutputSchemasV1['artifact.get'].parse(value(await member.execute('artifact.get', { artifactId: setup.artifactId })));
    expect(localRead.artifact).toMatchObject({ artifactId: setup.artifactId, revision: setup.revision });
    const apiToken = foreignEncryptedRequester ? null : await mintRequesterToken(home, member, memberAccountId, mode);
    const client = apiToken ? connect({ endpoint: home.actionServerApiUrl, token: apiToken.token }) : null;
    try {
        const ref = { kind: 'doc' as const, artifactId: setup.artifactId, serverId: home.serverId };
        const attachment = { purpose: 'setup' as const, ref, contentRevision: setup.revision };
        const update: ProjectSourcesUpdateInputV1 = { ...address, expectedRevision: created.revision, patch: { attachment: { kind: 'attach', attachment } } };
        const target = { kind: 'machine' as const, machineId: machine.target.machineId };
        const submitFromApiToken = () => {
            if (!client) throw new Error('This fixture uses the signed terminal');
            return client.actions.execute('projects.sources.update', update, { target });
        };
        const submitFromTerminal = (requester: TestAccount) => dispatchOriginalAccountAction({
            actionId: 'projects.sources.update', input: update, target, requestId: randomUUID(),
            credentials: requester.credentials, serverHttpBaseUrl: home.actionServerApiUrl, serverIdentityId: home.serverId,
        });
        let submitted: unknown;
        if (machineOwner === 'custodian') {
            if (mode === 'plain') {
                await expect(submitFromApiToken()).rejects.toMatchObject({ code: 'requester_account_context_unavailable',
                    details: { phase: 'target_requester_context' } });
            }
            const afterPlacementRefusal = readSource(value(await member.executeAsPerson('projects.sources.read', address))).source;
            expect(afterPlacementRefusal.revision).toBe(created.revision);
            expect(afterPlacementRefusal.attachments ?? []).toHaveLength(0);
            const deniedRequest = ActionApprovalRequestCreatedResultSchema.parse(value(await submitFromTerminal(owner)));
            const ownerReviewer = await owner.actionsFromAccountCli();
            home.takeRequestObservations();
            const deniedDecision = await ownerReviewer.execute('approval.request.decide', {
                artifactId: deniedRequest.artifactId, decision: 'approve',
            });
            expect(deniedDecision.ok, deniedDecision.ok ? undefined : JSON.stringify(deniedDecision)).toBe(true);
            const denied = ApprovalRequestGetResultV1Schema.parse(value(await owner.execute('approval.request.get', {
                artifactId: deniedRequest.artifactId,
            })));
            expect(ApprovalRequestPublicSettlementSchema.parse(denied.request).execution).toMatchObject({
                ok: false, errorCode: 'artifact_unavailable',
            });
            expect(home.takeRequestObservations().filter(({ method, path }) =>
                method === 'PATCH' && path.startsWith('/v1/projects/sources/'))).toHaveLength(0);
            const afterArtifactRefusal = readSource(value(await member.executeAsPerson('projects.sources.read', address))).source;
            expect(afterArtifactRefusal.revision).toBe(created.revision);
            expect(afterArtifactRefusal.attachments ?? []).toHaveLength(0);
            submitted = value(await submitFromTerminal(member));
        } else {
            submitted = await submitFromApiToken();
        }
        const { artifactId } = ActionApprovalRequestCreatedResultSchema.parse(submitted);
        await expect(owner.executeAsPerson('approval.request.decide', { artifactId, decision: 'approve' }))
            .resolves.toMatchObject({ ok: false, errorCode: 'approval_not_found' });
        const afterRefusal = readSource(value(await member.executeAsPerson('projects.sources.read', address))).source;
        expect(afterRefusal.revision).toBe(created.revision);
        expect(afterRefusal.attachments ?? []).toHaveLength(0);

        home.takeRequestObservations();
        const executeApproval = mode === 'plain' ? (await member.actionsFromAccountCli()).execute : member.executeAsPerson;
        const decision = await executeApproval('approval.request.decide', { artifactId, decision: 'approve' });
        expect(decision.ok, decision.ok ? undefined : JSON.stringify(decision)).toBe(true);
        const receipt = ApprovalRequestGetResultV1Schema.parse(value(await member.execute('approval.request.get', { artifactId })));
        expect(receipt.request).toMatchObject({ actionId: 'projects.sources.update', decision: { kind: 'approve' } });
        const settlement = ApprovalRequestPublicSettlementSchema.parse(receipt.request);
        const wire = home.takeRequestObservations().map(({ method, path, statusCode }) => ({ method, path, statusCode }))
            .filter(({ path }) => path.startsWith('/v1/artifacts/') || path.startsWith('/v1/projects/sources/'));
        expect(settlement.execution.ok, JSON.stringify({ code: settlement.execution.errorCode, wire })).toBe(true);
        const persisted = readSource(value(await owner.executeAsPerson('projects.sources.read', address))).source;
        expect(persisted).toMatchObject({ revision: created.revision + 1,
            attachments: [{ ...attachment, publishedBy: { accountId: memberAccountId } }] });
    } finally {
        if (client) await client.close();
    }
    if (apiToken) value(await member.executeAsPerson('account.apiTokens.revoke', { tokenId: apiToken.tokenId }));
});
