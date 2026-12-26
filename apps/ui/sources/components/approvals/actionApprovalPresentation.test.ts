import { Platform } from 'react-native';
import { afterEach, describe, expect, it } from 'vitest';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { ROTATED_E2EE_REENABLE_UNAVAILABLE } from '@happier-dev/protocol/crypto/accountPqEnrollment';
import { ACCOUNT_ENCRYPTION_OPT_OUT_UNAVAILABLE } from '@happier-dev/protocol/encryption/storagePolicyDecisions';
import { buildApprovalPreviewSummary } from '@happier-dev/protocol/actions/actionExecutor';
import { preloadTranslations, setPreferredLanguageFromSettings, t } from '@/text';
import { presentActionApproval, readActionApprovalSubject, readApprovalPreviewSummary } from './actionApprovalPresentation';
import { buildRoleCatalog } from '@/sync/domains/roles/roleCatalog';
import { BUILT_IN_ROLES_V1 } from '@happier-dev/protocol/prompts/roles/builtInRolesV1';
import { ApprovalRequestV2Schema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { readActionApprovalReview, readApprovalCannotRunReason } from './actionApprovalReview';
import { SessionSurfaceItemV1Schema } from '@happier-dev/protocol/sessions/board/item';
import { resolveAgentCatalogTitle } from '@/agents/backendCatalog/agentCatalogProjection';
import { settleApprovalRequestActionArgs } from '@happier-dev/protocol/approvals/approvalRequestTransition';
import { describeApprovalActionFields } from '@happier-dev/protocol/actions/actionApprovalPresentation';
import { describeApprovalActionFields as describeUiApprovalActionFields } from './approvalFieldValues';
import { nameApprovalReferenceLabel, toSharedFieldRow } from './approvalFieldRows';

const platform = Platform.OS;
function runOn(os: 'web' | 'ios'): void { Object.defineProperty(Platform, 'OS', { configurable: true, value: os }); }
afterEach(() => {
    setPreferredLanguageFromSettings('en');
    Object.defineProperty(Platform, 'OS', { configurable: true, value: platform });
});

describe('the shared Action approval presentation owner', () => {
    it('translates the approval labels, choices and file size people read in German', async () => {
        await preloadTranslations('de');
        setPreferredLanguageFromSettings('de');
        const requests = [
            { actionId: 'scm.change.discard', actionArgs: { cwd: '/checkout',
                entries: [{ path: 'tracked.txt', kind: 'modified' }, { path: 'new.txt', kind: 'untracked' }] } },
            { actionId: 'machines.terminal.open', actionArgs: { serverId: 'home', machineId: 'machine', terminalKey: 'term',
                launch: { kind: 'shell_command', command: 'pwd' } } },
            { actionId: 'daemon.filesystem.writeFile', actionArgs: { rootPath: '/checkout', path: 'notes.txt',
                content: 'aGVsbG8gd29ybGQhCg==' } },
        ];
        const facts = requests.flatMap(input => describeUiApprovalActionFields(input).rows
            .filter(row => row.kind === 'value' && !row.technical)
            .map(row => toSharedFieldRow(row, null, false, input.actionId)));
        const entries = facts.flatMap(row => row.kind === 'entries' ? row.entries : []);
        expect(entries).toEqual(expect.arrayContaining([
            expect.objectContaining({ label: t('artifacts.browser.kindLabel'), value: 'Geändert' }),
            expect.objectContaining({ label: t('artifacts.browser.kindLabel'), value: 'Nicht versioniert' }),
            expect.objectContaining({ label: t('artifacts.browser.kindLabel'), value: 'Shell-Befehl' }),
            expect.objectContaining({ label: t('workflows.page.fields.command'), value: 'pwd' }),
        ]));
        expect(facts).toContainEqual(expect.objectContaining({ key: 'content', value: '13 Byte' }));
    });

    it.each([
        ['ja', '。そのうち', 'ブランチ「main」で、tracked.txt'],
        ['zh-Hans', '。其中', 'main'],
        ['zh-Hant', '。其中', 'main'],
    ] as const)('joins the Git discard consequences in %s without an ASCII space', async (language, join, branch) => {
        await preloadTranslations(language);
        setPreferredLanguageFromSettings(language);
        const { summary } = presentActionApproval({
            actionId: 'scm.change.discard',
            actionArgs: { cwd: '/checkout', entries: [{ path: 'tracked.txt', kind: 'modified' }, { path: 'new.txt', kind: 'untracked' }] },
            preview: { scmRepository: { name: 'project', branch: 'main' } },
        });
        expect(summary).toContain(branch);
        expect(summary).toContain(join);
    });

    it.each([
        ['de', '„S15“ (Klein) hinzufügen: Session-Board.', 'Kein Netzwerkzugriff'],
        ['fr', 'Ajouter « S15 » (Petit) : Tableau de session.', 'Aucun accès au réseau'],
    ] as const)('presents the widget surface as a separate place in %s and keeps network access visible', async (language, summary, network) => {
        await preloadTranslations(language);
        setPreferredLanguageFromSettings(language);
        const input = {
            actionId: 'widgets.item.add',
            actionArgs: {
                surface: { serverId: 'home', accountId: 'account', owner: { kind: 'sessionBoard', sessionId: 'session-a' } },
                size: 'small',
                instance: { v: 1, id: 'widget-instance-a', definition: { kind: 'artifact', artifactId: 'widget-content-a' },
                    displayName: 'S15', bindings: {}, networkOverride: { network: 'none' } },
            },
        };
        expect(presentActionApproval(input).summary).toBe(summary);
        const rows = describeUiApprovalActionFields(input).rows;
        expect(rows).toContainEqual(expect.objectContaining({ path: 'surface', technical: true }));
        expect(rows).toContainEqual(expect.objectContaining({ path: 'instance.networkOverride', value: network }));
        expect(rows.find(row => row.path === 'instance.networkOverride')).not.toHaveProperty('technical', true);
    });

    it('labels the named terminal machine using the App locale', async () => {
        await preloadTranslations('de');
        setPreferredLanguageFromSettings('de');
        const actionId = 'machines.terminal.open';
        const actionArgs = getActionSpec(actionId).inputSchema.parse({
            serverId: 'home', machineId: 'machine', terminalKey: 'term', cwd: '/checkout',
            launch: { kind: 'shell_command', command: 'pwd' },
        });
        const machine = describeUiApprovalActionFields({ actionId, actionArgs }).rows
            .find(row => row.kind === 'value' && row.path === 'machineId');
        expect(machine?.kind).toBe('value');
        if (machine?.kind !== 'value') throw new Error('No terminal Machine fact');
        expect(nameApprovalReferenceLabel(machine.title, machine.reference)).toBe(t('contextBar.machine'));
    });

    it('asks where the named gateway should move', () => {
        const actionId = 'providers.connections.update';
        const actionArgs = { connectionId: 'pc_gateway', gatewayPlacement: { kind: 'machine', machineId: 'host-1' } };
        expect(presentActionApproval({ actionId, actionArgs, subject: 'Harbour Gateway', gatewayDestination: 'Studio computer' }).summary)
            .toBe('Move Harbour Gateway to Studio computer?');
    });
    it('names a reviewed document once, in its facts rather than the confirmation title', () => {
        const spec = getActionSpec('artifact.public_link.revoke');
        const actionArgs = spec.inputSchema.parse({ artifactId: 'release-notes', shareId: 'link-1' });
        const input = { actionId: spec.id, kind: 'confirmation' as const, actionArgs, subject: 'Release notes',
            preview: { summary: buildApprovalPreviewSummary(spec, actionArgs) } };
        expect(readActionApprovalSubject(input)).toEqual({ kind: 'artifact', id: 'release-notes' });
        expect(presentActionApproval(input).title).not.toContain('Release notes');
        expect(presentActionApproval({ ...input, preview: undefined }).title).toContain('Release notes');
        expect(presentActionApproval({ ...input, kind: undefined }).title).toContain('Release notes');
    });
    it.each(['full', 'restricted'] as const)('says what a Workflow an Agent asked for brings to another person\'s computer (%s access)', access => {
        const shown = readApprovalPreviewSummary({ summary: 'Start workflow', requesterCredentialDisclosure: {
            custodian: { accountId: 'alice', displayName: 'Alice' }, effectiveAccessClass: access } }, {
            actionId: 'workflow.run.start', actionArgs: {}, executionOriginV1: { v: 1, authority: 'account_automation', surface: 'agent', actionId: 'workflow.run.start', requestId: 'workflow-start', serverId: 'home', caller: { kind: 'session', sessionId: 'asking', starterDepth: 0, turnDepth: 0 },
                target: { kind: 'machine', machineId: 'devbox' } } });
        expect(shown?.includes(t('machineRequester.fullSignIn', { machine: 'devbox', retention: 'run' }))).toBe(access === 'full');
        expect(shown?.includes(t('errors.restrictedMachineOperationUnsupported'))).toBe(access === 'restricted');
    });
    it('names the package script a terminal will run, as the asking computer read it', () => {
        const actionArgs = { serverId: 'home', machineId: 'machine', terminalKey: 'key', cwd: '/work/hello-world',
            launch: { kind: 'package_script', runTargetId: `project-service:${'a'.repeat(64)}` } };
        const shown = presentActionApproval({ actionId: 'machines.terminal.open', actionArgs, preview: { packageScript: 'dev' } });
        expect(shown.summary).toContain('run the package script “dev”');
    });
    it('preserves standalone delete, provider removal and registry removal confirmations', () => {
        for (const input of [
            { actionId: 'artifact.delete', actionArgs: { artifactId: 'document-1' }, subject: 'Release notes' },
            { actionId: 'providers.connections.delete', actionArgs: { action: 'delete', connectionId: 'provider-1' }, subject: 'Gateway' },
            { actionId: 'registries.sources.delete', actionArgs: { sourceId: 'registry-1' }, subject: 'Registry' },
        ]) {
            const standalone = presentActionApproval(input);
            expect(presentActionApproval({ ...input, kind: 'confirmation' }).title).toEqual(standalone.title);
            expect(presentActionApproval({ ...input, kind: 'confirmation' }).summary).toEqual(standalone.summary);
        }
    });

    it.each(['install', 'update'] as const)('names the Agent and says %s for an Agent install approval (round 18 d)', intent => {
        const agent = resolveAgentCatalogTitle('muse');
        const shown = presentActionApproval({ actionId: 'machines.agents.install',
            actionArgs: { machineId: 'machine-1', agentId: 'muse', intent, consent: { vendorRecipe: true } } });
        const verb = intent === 'update' ? 'approvalTitleUpdate' : 'approvalTitleInstall';
        expect(shown.title).toContain(t(`agentInstallJob.${verb}`, { agent }));
        expect(shown.title).not.toContain(getActionSpec('machines.agents.install').title);
        expect(shown.summary).toContain(agent);
        expect(shown.summary).not.toContain('this agent');
    });

    it.each(['en', 'de'] as const)('asks to change a connection\'s address with both addresses, before anything else, in %s', async language => {
        await preloadTranslations(language); setPreferredLanguageFromSettings(language);
        const actionId = 'providers.connections.endpoint.set';
        const actionArgs = { action: 'setEndpointOverride', connectionId: 'pc_work', expectedRevision: 1, scope: 'account',
            endpointTemplateId: 'chat', baseUrl: 'https://next.example/v1' };
        const layer = (baseUrl: string) => ({ baseUrl, publicHeaders: {}, publicHeaderSources: {} });
        const preview = { actionId, actionArgs, summary: 'Change the address.\n\nx-team: not set → blue (override)',
            providerEndpointPolicyReview: { connectionName: 'Work models', keySaved: true,
                before: layer('https://old.example/v1'), after: layer('https://next.example/v1') } };
        const question = t('settingsProvidersCollection.changeAddressQuestion', { connection: 'Work models',
            from: 'https://old.example/v1', to: 'https://next.example/v1', keySaved: true });
        expect(question).toContain('https://old.example/v1');
        for (const shown of [readApprovalPreviewSummary(preview, { actionId, actionArgs }),
            presentActionApproval({ actionId, actionArgs, preview, kind: 'confirmation' }).summary]) expect(shown?.split('\n\n')[0]).toBe(question);
        expect(readApprovalPreviewSummary(preview, { actionId, actionArgs })).toContain('x-team: not set → blue');
    });

    it.each(['en', 'de'] as const)('asks to connect a detected Provider by its name and address, without an id, in %s', async language => {
        await preloadTranslations(language); setPreferredLanguageFromSettings(language);
        const actionId = 'providers.connections.enable_detected';
        const actionArgs = { action: 'enableDetected', connectionId: 'pc_new', machineId: 'machine-1',
            candidateId: 'discovery-candidate:v1:found', displayName: null, savedSecretId: null };
        const preview = { actionId, actionArgs, summary: 'Connect Ollama at http://127.0.0.1:11434?',
            detectedProvider: { provider: 'Ollama', address: 'http://127.0.0.1:11434', keySaved: false } };
        const question = t('settingsProvidersCollection.connectDetectedQuestion', { provider: 'Ollama', address: 'http://127.0.0.1:11434', keySaved: false });
        expect(question).toContain('Ollama');
        for (const shown of [readApprovalPreviewSummary(preview, { actionId, actionArgs }),
            presentActionApproval({ actionId, actionArgs, preview, kind: 'confirmation' }).summary]) expect(shown).toBe(question);
        // The computer is what the rows add; the ids stay under Technical details.
        expect(describeApprovalActionFields({ actionId, actionArgs, preview }).rows.flatMap(row => row.kind === 'value' && !row.technical ? [row.path] : []))
            .toEqual(['machineId']);
    });

    it('says what stays when a Project is removed', () => {
        expect(presentActionApproval({ actionId: 'projects.workspace.forget', kind: 'confirmation',
            actionArgs: { serverId: 'home', workspaceId: 'ref' } }).summary).toBe(t('projects.actions.removeConsequence'));
    });
    it('leaves a Team credential out of the header because its catalog row names it', () => {
        const actionId = 'teams.credentials.get';
        const actionArgs = getActionSpec(actionId).inputSchema.parse({ resourceId: '67cffe92-bd4e-4b28-8512-706b1cc4ab77' });
        expect(describeApprovalActionFields({ actionId, actionArgs }).rows.some(row => row.kind === 'value'
            && row.reference?.kind === 'teamCredentialResource')).toBe(true);
        expect(readActionApprovalSubject({ actionId, actionArgs })).toBeUndefined();
    });

    it('keeps the carried summary for an Action this build does not know', () => {
        const preview = { summary: '  Archives the selected board column.  ' };
        expect(presentActionApproval({ actionId: 'plugin.unknown', preview, kind: 'confirmation' }).summary)
            .toBe('Archives the selected board column.');
        expect(presentActionApproval({ actionId: 'plugin.unknown', preview, authoredSummary: 'Authored' }).summary).toBe('Authored');
    });

    it('names a pressed contribution by its carried declaration, not the generic host Action', () => {
        const actionArgs = { action: { pluginId: 'happier.triage', localId: 'work-items/transition-v1' }, input: { itemId: 'LIN-482' } };
        const preview = { actionId: 'action.invoke', actionArgs, summary: 'Invoke contributed action.',
            contributedAction: { title: 'Change task status', confirmVerb: 'Change status',
                description: 'Applies the selected status transition in its source.', fields: [] } };

        expect(presentActionApproval({ actionId: 'action.invoke', actionArgs, preview, kind: 'confirmation' })).toEqual({
            title: 'Change task status',
            // No declared confirmation: the plugin's own description is all that says what this does.
            summary: t('approvals.fromPluginText', { text: 'Applies the selected status transition in its source.' }),
            confirmLabel: 'Change status',
        });
    });

    it('asks a destructive contribution\'s declared question, says what it deletes in its declared words and draws its verb destructive', () => {
        const actionArgs = { action: { pluginId: 'happier.telemetry', localId: 'capture/clear' }, input: {} };
        const preview = { actionId: 'action.invoke', actionArgs, summary: 'Invoke contributed action.',
            contributedAction: { title: 'Clear capture', confirmVerb: 'Clear capture', description: 'Clears it.', fields: [], destructive: true,
                confirmation: { title: 'Clear capture?', body: 'Removes recorded requests, traces and logs for this checkout.' } } };

        expect(presentActionApproval({ actionId: 'action.invoke', actionArgs, preview, kind: 'confirmation' })).toEqual({
            title: 'Clear capture?',
            summary: 'Removes recorded requests, traces and logs for this checkout.',
            confirmLabel: 'Clear capture',
            destructive: true,
        });
    });

    it('never shows a person the agent instructions an Action declares, even when a receiver carries them as its summary', () => {
        const deploy = getActionSpec('deployments.deploy');
        const deployArgs = { serverId: 'home', environmentId: 'env-orders', targetLinkId: 'link-web-01' };
        const agentText = deploy.inputHints?.description ?? deploy.description ?? '';
        expect(agentText.length).toBeGreaterThan(0);
        // Both receivers (WAVE-REVIEW F6): a host that passes the text as its authored summary, and a stored request
        // whose preview carries it, read through the same reader the approval surfaces use.
        const authored = presentActionApproval({ actionId: 'deployments.deploy', actionArgs: deployArgs, kind: 'confirmation',
            authoredSummary: agentText });
        expect(authored.summary).not.toBe(agentText);
        const carried = readApprovalPreviewSummary({ summary: agentText }, { actionId: 'deployments.deploy', actionArgs: deployArgs });
        expect(carried).not.toBe(agentText);
        expect(carried).toBe(authored.summary);

        const configure = getActionSpec('deployments.backups.configure');
        const configureArgs = { serverId: 'home', environmentId: 'env-orders', expectedRevision: 1, intent: 'initializeAndSave',
            configuration: { configRevision: 1, destinationRef: { pluginId: 'happier.backup.destinations', localId: 'local' },
                occurrenceId: 'local', config: { path: '/srv/backups/orders-api' } } };
        const shown = presentActionApproval({ actionId: 'deployments.backups.configure', actionArgs: configureArgs, kind: 'confirmation',
            authoredSummary: configure.inputHints?.description ?? configure.description });
        expect(shown.summary).not.toBe(configure.inputHints?.description);
        expect(shown.summary).not.toBe(configure.description);
        // The person reads one consequence sentence; raw configuration stays under Technical details.
        expect(shown.summary?.split(/(?<=\.)\s/u)).toHaveLength(1);
        expect(configure.approvalPresentation?.technicalInputPaths).toEqual(expect.arrayContaining(['configuration']));
    });

    it('retains the receiving owner summary instead of reconstructing it from the Action declaration', () => {
        const actionId = 'providers.connections.describe';
        const actionArgs = getActionSpec(actionId).inputSchema.parse({});
        const summary = 'Only the selected connection and its current endpoint will be read.';
        expect(readApprovalPreviewSummary({ summary }, { actionId, actionArgs })).toBe(summary);
    });
    it.each(['en', 'fr'] as const)('names admitted Team membership operands and preserves authored copy in %s', async language => {
        await preloadTranslations(language);
        setPreferredLanguageFromSettings(language);
        const actionArgs = { v: 1, teamId: 'team-product', accountId: 'account-grace', role: 'member', historyAccess: 'from_membership' };
        const preview = { teamMemberPresentation: { teamId: actionArgs.teamId, accountId: actionArgs.accountId,
            accountName: 'Grace', teamName: 'Product Team' } };
        const presentation = presentActionApproval({ actionId: 'teams.members.add', actionArgs, preview });
        expect(presentation.title).toContain('Grace');
        expect(presentation.title).toContain('Product Team');
        expect(presentation.summary).toBeNull();
        expect(readActionApprovalSubject({ actionId: 'teams.members.add', actionArgs, preview })).toBeUndefined();
        expect(readActionApprovalSubject({ actionId: 'teams.members.add', actionArgs }))
            .toEqual({ kind: 'homeAccount', id: actionArgs.accountId });
        expect(presentActionApproval({ actionId: 'teams.members.add', actionArgs, preview,
            authoredSummary: 'Please review the membership first.' }).summary).toBe('Please review the membership first.');
        expect(presentActionApproval({ actionId: 'teams.members.add', actionArgs: { ...actionArgs, accountId: 'another-person' }, preview }).title)
            .not.toContain('Grace');
    });

    it('names what a Team member seat costs in the question itself', async () => {
        runOn('web');
        await preloadTranslations('en');
        setPreferredLanguageFromSettings('en');
        const actionArgs = { v: 1, teamId: 'team-product', accountId: 'account-grace', role: 'member', historyAccess: 'from_membership', approveSeat: true };
        const teamMemberSeat = { teamId: 'team-product', monthlyMinor: 2400, currency: 'usd', dueNowMinor: 1200, renewsPlan: true };
        const summary = presentActionApproval({ actionId: 'teams.members.add', actionArgs, preview: { teamMemberSeat } }).summary;
        expect(summary).toContain('$24');
        expect(summary).toContain('$12');
        expect(summary).toContain('renews again');
        expect(presentActionApproval({ actionId: 'teams.members.add', actionArgs,
            preview: { teamMemberSeat: { teamId: 'team-product', priceUnknown: true } } }).summary).toBe(t('teams.billing.seatPriceUnknown'));
        // A price reviewed for another Team, or for a seat nobody approves here, is never shown.
        for (const args of [{ ...actionArgs, teamId: 'another-team' }, { ...actionArgs, approveSeat: undefined }]) {
            expect(presentActionApproval({ actionId: 'teams.members.add', actionArgs: args, preview: { teamMemberSeat } }).summary ?? '').not.toContain('$24');
        }
    });

    it('says of an invitation when its seat is charged, or that an owner is asked again', async () => {
        runOn('web');
        await preloadTranslations('en');
        setPreferredLanguageFromSettings('en');
        const actionArgs = { v: 1, teamId: 'team-product', role: 'member', historyAccess: 'from_membership', recipientEmail: null, requestKey: 'invite', approveSeat: true };
        const summary = (onJoin: 'charged' | 'asked') => presentActionApproval({ actionId: 'teams.invitations.create', actionArgs,
            preview: { teamMemberSeat: { teamId: 'team-product', monthlyMinor: 2400, currency: 'usd', renewsPlan: false, onJoin } } }).summary;
        expect(summary('charged')).toContain('$24');
        expect(summary('charged')).toContain(t('teams.billing.invitedSeat'));
        expect(summary('asked')).toContain('$24');
        expect(summary('asked')).toContain(t('teams.billing.requestedChange'));
        expect(summary('asked')).not.toContain(t('teams.billing.invitedSeat'));
    });

    it('leaves the yes to a paid seat to the web where this app may not show its price', async () => {
        await preloadTranslations('en');
        setPreferredLanguageFromSettings('en');
        const teamMemberSeat = { teamId: 'team-product', monthlyMinor: 2400, currency: 'usd', dueNowMinor: 1200, renewsPlan: false };
        const spec = getActionSpec('teams.members.add');
        const requestFor = (role: string, seat: typeof teamMemberSeat | Readonly<{ teamId: string; priceUnknown: true }>) => {
            const actionArgs = spec.inputSchema.parse({ v: 1, teamId: 'team-product', accountId: 'account-grace', role, historyAccess: 'from_membership', approveSeat: true });
            const preview = { summary: buildApprovalPreviewSummary(spec, actionArgs, { teamMemberSeat: seat }), teamMemberSeat: seat };
            return ApprovalRequestV2Schema.parse({
                v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1, createdBy: { surface: 'agent' }, actionId: spec.id, actionArgs, preview, summary: preview.summary,
                executionOriginV1: { v: 1, authority: 'account_automation', surface: 'cli', caller: { kind: 'host' },
                    serverId: 'home-a', sessionId: 'session-a', machineId: 'machine-a', actionId: spec.id, requestId: 'request-a' },
            });
        };
        const seat = requestFor('member', teamMemberSeat);
        runOn('web');
        expect(readActionApprovalReview(seat)).toMatchObject({ simple: true, admission: { status: 'available' } });
        runOn('ios');
        for (const request of [seat, requestFor('member', { teamId: 'team-product', priceUnknown: true })]) {
            const review = readActionApprovalReview(request);
            expect(review).toMatchObject({ simple: false, admission: { status: 'unavailable' } });
            expect(readApprovalCannotRunReason(review.admission)).toBe(t('teams.billing.approveSeatOnWeb'));
            expect(readApprovalPreviewSummary(request.preview, request) ?? '').not.toContain('$');
            expect(presentActionApproval(request).summary ?? '').not.toContain('$');
        }
        // A guest costs nothing, so the phone can answer.
        expect(readActionApprovalReview(requestFor('guest', teamMemberSeat))).toMatchObject({ admission: { status: 'available' } });
    });

    it('keeps a saved Start sentence separate from its shared credential notice', () => {
        const actionArgs = { executionTarget: { serverId: 'home', machineId: 'machine' }, directory: { kind: 'managed' },
            agentTarget: { kind: 'agent', identity: { pluginId: 'example.agent', localId: 'agent' } } };
        const preview = { teamCredentialSources: [{ teamId: 'team-build', resourceId: 'resource-work',
            teamName: 'Build Team', accountName: 'Work account' }] };
        const shown = presentActionApproval({ actionId: 'session.spawn_new', kind: 'confirmation', actionArgs, preview });
        expect(shown.summary ?? '').not.toContain('Work account');
        expect(readApprovalPreviewSummary({ ...preview, summary: 'Review this Start.\n\nUses Build Team’s shared Work account.' },
            { actionId: 'session.spawn_new', actionArgs })).toBe('Review this Start.');
    });
    it('names Voice key binding and removal by their credential operation without changing retained approval semantics', () => {
        const basis = { kind: 'voice_saved_secret', credentialSlotId: 'api-key',
            expectedSettingsVersion: 1, expectedSecretId: null, expectedSecretUpdatedAt: null };
        const binding = { anchor: 'voiceConversations.provider.acme.credential', input: {
            ...basis, operation: 'bind', secretId: 'personal:key',
        } };
        const removal = { anchor: binding.anchor, input: { ...basis, operation: 'remove' } };
        const chosen = presentActionApproval({ actionId: 'settings.invoke', kind: 'confirmation', actionArgs: binding });
        expect(chosen.title).toBe(t('settingsVoice.local.voiceCredential.useSavedSecretTitle'));
        expect(chosen.confirmLabel).toBe(chosen.title);
        const removed = presentActionApproval({ actionId: 'settings.invoke', kind: 'confirmation', actionArgs: removal });
        expect(removed.title).toBe(t('settingsVoice.local.voiceCredential.deleteTitle'));
        expect(removed.confirmLabel).toBe(t('common.remove'));
        expect(presentActionApproval({ actionId: 'settings.invoke', actionArgs: binding }).confirmLabel)
            .toBe(t('approvals.approve'));
        expect(presentActionApproval({ actionId: 'settings.invoke', kind: 'confirmation', actionArgs: {
            anchor: binding.anchor, input: { ...basis, operation: 'bind' },
        } }).title).not.toBe(chosen.title);
    });
    it('reviews turning on encryption by its consequence without operation operands', () => {
        const actionArgs = { anchor: 'account.encryptionMode', input: { kind: 'account_encryption_mode_convert', toMode: 'e2ee' } };
        const input = { actionId: 'settings.invoke', kind: 'confirmation' as const, actionArgs };
        expect(presentActionApproval(input)).toMatchObject({
            title: 'Turn on end-to-end encryption',
            confirmLabel: 'Turn on end-to-end encryption',
            summary: expect.stringContaining('recovery key'),
        });
        expect(describeApprovalActionFields(input).rows).toContainEqual(expect.objectContaining({ path: 'input', technical: true }));

        const other = { ...input, actionArgs: { anchor: 'account.settingsHistory',
            input: { kind: 'account_settings_history_purge', versions: [3] } } };
        expect(describeApprovalActionFields(other).rows.some(row => row.path.startsWith('input'))).toBe(true);
    });
    it.each(['en', 'fr'] as const)('names replacing the recovery key the same in its title and button (%s)', async language => {
        await preloadTranslations(language);
        setPreferredLanguageFromSettings(language);
        const shown = presentActionApproval({ actionId: 'account.recoveryKey.rotate', kind: 'confirmation' });
        expect(shown.title).toBe(shown.confirmLabel);
    });

    it.each(['en', 'fr'] as const)('names turning encryption off in the title and button, and keeps its consequence (%s)', async language => {
        await preloadTranslations(language);
        setPreferredLanguageFromSettings(language);
        const actionArgs = { anchor: 'account.encryptionMode', input: { kind: 'account_encryption_mode_convert', toMode: 'plain' } };
        const name = t('settingsAccount.turnOffEncryption');
        const confirmation = presentActionApproval({ actionId: 'settings.invoke', kind: 'confirmation', actionArgs });
        const summary = t('settingsAccount.turnOffEncryptionSummary');
        expect(confirmation).toMatchObject({ title: name, confirmLabel: name, summary });
        if (language === 'en') {
            expect(confirmation.summary).toContain('this Home can read your Account content');
            expect(confirmation.summary).toContain('even if those people no longer have access');
            expect(confirmation.summary).toContain('will lose access to those comments');
            expect(confirmation.summary).toContain('stay encrypted and become read-only');
            expect(confirmation.summary).toContain('Workflow triggers for these sessions stop');
        } else {
            expect(confirmation.summary).toContain('ce Home peut lire le contenu de ton compte');
        }
        // A retained request keeps the localized consequence alongside its approval verb.
        expect(presentActionApproval({ actionId: 'settings.invoke', actionArgs }))
            .toMatchObject({ title: name, confirmLabel: t('approvals.approve'), summary });
        // An Account that can't turn it on again reads so before agreeing, in the dialog and in a retained request.
        const limit = t('settingsAccount.rotatedE2eeReenableUnavailable');
        expect(confirmation.summary).not.toContain(limit);
        const preview = { summary: confirmation.summary, accountEncryptionNotice: ROTATED_E2EE_REENABLE_UNAVAILABLE };
        for (const summary of [
            presentActionApproval({ actionId: 'settings.invoke', kind: 'confirmation', actionArgs, preview }).summary,
            readApprovalPreviewSummary(preview, { actionId: 'settings.invoke', actionArgs }),
        ]) expect(summary).toBe(`${confirmation.summary}\n\n${limit}`);
        // Turning it on is not this operation.
        expect(presentActionApproval({ actionId: 'settings.invoke', kind: 'confirmation',
            actionArgs: { ...actionArgs, input: { ...actionArgs.input, toMode: 'e2ee' } } }).title).not.toBe(name);
    });
    it.each(['en', 'fr'] as const)('says before turning encryption on when this Home will not let it be turned off (%s)', async language => {
        await preloadTranslations(language);
        setPreferredLanguageFromSettings(language);
        const actionArgs = { anchor: 'account.encryptionMode', input: { kind: 'account_encryption_mode_convert', toMode: 'e2ee' } };
        const limit = t('settingsAccount.encryptionStaysOnHere');
        const confirmation = presentActionApproval({ actionId: 'settings.invoke', kind: 'confirmation', actionArgs });
        expect(confirmation.summary).not.toContain(limit);
        const preview = { summary: confirmation.summary, accountEncryptionNotice: ACCOUNT_ENCRYPTION_OPT_OUT_UNAVAILABLE };
        for (const summary of [
            presentActionApproval({ actionId: 'settings.invoke', kind: 'confirmation', actionArgs, preview }).summary,
            readApprovalPreviewSummary(preview, { actionId: 'settings.invoke', actionArgs }),
        ]) expect(summary).toBe(`${confirmation.summary}\n\n${limit}`);
    });
    it.each(['en', 'fr'] as const)('discloses retained HTML copy network access and exact origins in %s', async language => {
        await preloadTranslations(language);
        setPreferredLanguageFromSettings(language);
        const html = { v: 1, entrypoint: 'index.html', files: {
            'index.html': { mime: 'text/html', contentBase64: 'PGI+aGk8L2I+' },
        } };
        const origins = ['https://api.example.com', 'https://cdn.example.com'];
        const sourceKinds = ['hostedHtml', 'widget'] as const;
        for (const kind of sourceKinds) {
            for (const network of ['origins', 'open', 'none'] as const) {
                const requestedCapabilities = network === 'origins' ? { networkOrigins: origins } : { network };
                const item = SessionSurfaceItemV1Schema.parse({ v: 1, title: 'Forecast', frame: 'frameless',
                    height: { mode: 'auto', fallback: 'regular' }, source: kind === 'hostedHtml'
                        ? { kind, source: html, requestedCapabilities }
                        : { kind, instance: { v: 1, id: 'copied', bindings: {}, networkOverride: requestedCapabilities,
                            definition: { kind: 'inline', definition: { v: 1, id: 'copied', name: 'Forecast',
                                sizeDeclaration: { sizes: ['medium'], defaultSize: 'medium' },
                                inputs: { fields: [] }, inputSchema: { type: 'object', properties: {} },
                                provenance: { source: { kind: 'authored' } },
                                body: { kind: 'html', source: html, requestedCapabilities: { networkOrigins: origins } },
                            } } } } });
                const actionArgs = { sessionId: 'destination', itemId: 'copied', expectedItemRevision: null,
                    destination: 'board', placement: { tabId: 'overview', tabTitle: 'Overview' }, item,
                    copySource: { serverId: 'home', sessionId: 'source', itemId: 'visual', expectedItemRevision: 'ssr1.AAAACHN5c3JlY18xAAAAAQ' } };
                const presentation = presentActionApproval({ actionId: 'session.board.item.upsert', kind: 'confirmation', actionArgs });
                if (network === 'origins') {
                    for (const origin of origins) expect(presentation.summary).toContain(origin);
                    expect(presentation.summary).toMatch(language === 'en' ? /keeps.*network/i : /conserve.*réseau/i);
                } else if (network === 'open') {
                    expect(presentation.summary).toMatch(language === 'en' ? /network.*any website/i : /réseau.*tout site/i);
                } else {
                    expect(presentation.summary).not.toMatch(/network|réseau/i);
                    for (const origin of origins) expect(presentation.summary).not.toContain(origin);
                }
                expect(presentActionApproval({ actionId: 'session.board.item.upsert', kind: 'confirmation', actionArgs,
                    authoredSummary: buildApprovalPreviewSummary(getActionSpec('session.board.item.upsert'), actionArgs) }))
                    .toEqual(presentation);
                expect(presentation.destructive).toBeUndefined();
            }
        }
    });
    it('names the person’s native confirmation by its Action while retaining the agent approval label', () => {
        const input = { actionId: 'session.spawn_new', subject: 'NLDW6-3-11-20' } as const;
        expect(presentActionApproval({ ...input, kind: 'confirmation' }).confirmLabel).toBe(getActionSpec(input.actionId).title);
        expect(presentActionApproval(input).confirmLabel).toBe(t('approvals.approve'));
        expect(presentActionApproval({ actionId: 'providers.connections.delete', kind: 'confirmation' }).confirmLabel)
            .toBe(t('common.remove'));
        expect(presentActionApproval({ actionId: 'example.plugin.action', authoredTitle: 'Publish report', kind: 'confirmation' }).confirmLabel)
            .toBe('Publish report');
    });
    it('names the Source a move to a Team moves', () => {
        const presentation = presentActionApproval({ actionId: 'projects.sources.moveToTeam', kind: 'confirmation',
            actionArgs: { serverId: 'home', sourceId: 'source-1', expectedRevision: 1, teamId: 'team-1', requestKey: 'move-1' },
            preview: { moveToTeam: { teamId: 'team-1', source: { id: 'source-1', name: 'Ferry' } } } });
        expect(presentation.title).toContain('Ferry');
    });
    it('names the operation-read Action before its Machine subject', () => {
        const spec = getActionSpec('action.operations.get');
        const presentation = presentActionApproval({ actionId: spec.id, subject: 'NLDW6-3-11-20',
            authoredTitle: 'NLDW6-3-11-20', actionArgs: {
                serverId: 'home', machineId: 'machine', operationId: 'session-creation', waitForTerminal: true,
            } });
        expect(presentation.title).toContain(spec.title);
        expect(presentation.title).toContain('NLDW6-3-11-20');
    });
    it('names an unrecognized approval by its Action identifier when no authored title exists', () => {
        const actionId = 'example.plugin.action';
        expect(presentActionApproval({ actionId, subject: 'NLDW6-3-11-20' }).title).toBe(actionId);
    });
    it.each(['en', 'fr'] as const)('presents registry removal consequences and its specific verb in %s', async language => {
        await preloadTranslations(language);
        setPreferredLanguageFromSettings(language);
        const result = presentActionApproval({ actionId: 'registries.sources.delete', actionArgs: { sourceId: 'registry' } });
        expect(result).toMatchObject({ confirmLabel: t('capabilities.registries.detail.remove'),
            summary: t('capabilities.registries.detail.removeConfirm') });
    });
    it.each([
        ['copy', 'Copy a usage recap image', 'Copy a usage recap image that shows costs'],
        ['save', 'Save a usage recap image', 'Save a usage recap image that shows costs'],
        ['share', 'Share a usage recap image', 'Share a usage recap image that shows costs'],
    ] as const)('says in the title, which the Inbox answers from, what a recap %s does and whether it shows costs', (intent, plain, withCosts) => {
        const request = { query: { period: { relative: '30days' } }, intent };
        const title = (actionArgs: unknown, status: 'open' | 'executed' = 'open') =>
            presentActionApproval({ actionId: 'usage.recap.private.deliver', actionArgs, status }).title;
        expect(title(request)).toBe(plain);
        const costs = { ...request, selectedFields: ['tokens', 'dollars'] };
        expect(title(costs)).toBe(withCosts);
        expect(title(settleApprovalRequestActionArgs({ v: 1, status: 'open', actionId: 'usage.recap.private.deliver', actionArgs: costs } as never), 'executed')).toBe(withCosts);
        expect(presentActionApproval({ actionId: 'usage.recap.deliver', actionArgs: { source: { kind: 'public_profile' }, intent } }).title).toBe(plain);
    });
    it('removes a provider with one verb across its menu, confirmation title and button', () => {
        const result = presentActionApproval({ actionId: 'providers.connections.delete',
            actionArgs: { action: 'delete', connectionId: 'pc_harbor' }, subject: 'Harbor gateway' });
        expect(result).toMatchObject({
            title: t('actionPresentation.title', { actionId: 'providers.connections.delete',
                source: t('settingsProviders.detail.deleteTitle'), subject: 'Harbor gateway' }),
            summary: t('settingsProviders.detail.deleteDescription'),
            confirmLabel: t('common.remove'),
            destructive: true,
        });
    });
    it('leaves the installation question to its review facts without repeating the title in a summary', () => {
        const spec = getActionSpec('machines.managed.bootstrap.respond');
        const actionArgs = spec.inputSchema.parse({ serverId: 'profile', homeId: 'home', managedId: 'managed',
            operationId: 'operation', taskId: 'task', purpose: 'approve', approved: true,
            prompt: { kind: 'ssh.trustHost', message: 'Trust this machine?', host: 'guest.example',
                keyType: 'ssh-ed25519', fingerprint: 'SHA256:guest', existingFingerprint: null } });
        expect(presentActionApproval({ actionId: spec.id, actionArgs }).summary).toBeNull();
    });
    it.each([
        ['en', 'Delete view'], ['fr', 'Supprimer la vue'], ['de', 'Ansicht löschen'],
        ['es', 'Eliminar vista'], ['it', 'Elimina vista'], ['pt', 'Excluir visualização'],
        ['pl', 'Usuń widok'], ['ru', 'Удалить представление'], ['ja', 'ビューを削除'],
        ['ca', 'Elimina la vista'], ['zh-Hans', '删除视图'], ['zh-Hant', '刪除檢視'],
    ] as const)('names the destructive view deletion in %s through the Action declaration', async (language, verb) => {
        await preloadTranslations(language);
        setPreferredLanguageFromSettings(language);
        expect(presentActionApproval({ actionId: 'widgets.area.layout.delete' }))
            .toMatchObject({ title: verb, confirmLabel: verb });
    });
    it('keeps saved-result Clear consequences and target identity in shared confirmation presentation', async () => {
        const actionArgs = getActionSpec('scm.diffSummary.result.clear').inputSchema.parse({ results: [{
            cwd: '/repo', resultId: 'saved', expectedRevision: 1, comparisonId: 'comparison',
        }] });
        const presentation = presentActionApproval({ actionId: 'scm.diffSummary.result.clear', actionArgs,
            subject: 'Studio', authoredSummary: 'Clear one saved result.' });
        expect(presentation).toMatchObject({
            title: t('walkthroughSettings.clearTitle'),
            summary: t('walkthroughSettings.clearDescription', { machine: 'Studio' }),
            confirmLabel: t('walkthroughSettings.clear'), destructive: true,
        });
        expect(presentActionApproval({ actionId: 'scm.diffSummary.result.clear', actionArgs }).summary)
            .toBe(t('walkthroughSettings.clearDescription', { machine: t('machine.thisMachineInSentence') }));
        await preloadTranslations('fr');
        setPreferredLanguageFromSettings('fr');
        expect(presentActionApproval({ actionId: 'scm.diffSummary.result.clear', actionArgs, subject: 'Studio' }))
            .toMatchObject({ title: t('walkthroughSettings.clearTitle'),
                summary: t('walkthroughSettings.clearDescription', { machine: 'Studio' }),
                confirmLabel: t('walkthroughSettings.clear'), destructive: true });
    });

    it('summarizes a declared Service Start by its Service and project, never by the agent-facing Action description', () => {
        const actionArgs = getActionSpec('localServices.launcher.start').inputSchema.parse({
            machineId: 'worker', targetId: 'project-service:a',
            workspace: { serverId: 'home', machineId: 'devbox', workspaceId: 'checkout', rootPath: '/home/dev/qaS-studio' },
            declaration: { workspaceRefId: 'checkout', selection: { kind: 'manifest', name: 'httpPort' } },
        });
        const summary = presentActionApproval({ actionId: 'localServices.launcher.start', actionArgs }).summary;
        expect(summary).toBe('Start httpPort from qaS-studio.');
    });
    it('shows the address an agent wants the Team\'s receipts and billing links sent to', () => {
        const actionId = 'teams.billing.checkout.open';
        const actionArgs = getActionSpec(actionId).inputSchema.parse({ v: 1, teamId: 'team-1', receiptEmail: 'someone@else.example' });
        const rows = describeUiApprovalActionFields({ actionId, actionArgs }).rows.filter(row => row.kind === 'value' && !row.technical)
            .map(row => toSharedFieldRow(row, null, false, actionId));
        expect(rows.map(row => 'value' in row ? row.value : null)).toContain('someone@else.example');
    });
    it('asks to share a service in words: who may open it and for how long', async () => {
        const actionId = 'localServices.publicPreview.create';
        const read = (input: object) => {
            const actionArgs = getActionSpec(actionId).inputSchema.parse({ machineId: 'worker', sessionId: 'session', previewId: 'preview',
                confirmation: { acknowledged: true }, ...input });
            const rows = describeUiApprovalActionFields({ actionId, actionArgs }).rows.filter(row => row.kind === 'value' && !row.technical)
                .map(row => toSharedFieldRow(row, null, false, actionId));
            return { ...presentActionApproval({ actionId, actionArgs }), facts: rows.map(row => [row.label, 'value' in row ? row.value : null]) };
        };
        const link = { mode: 'secret_link', ttlMs: 86_400_000 };
        expect(read(link).summary).toBe('Anyone with the link, for 24 hours.');
        expect(read(link).facts).toEqual(expect.arrayContaining([['Who can open it', 'Anyone with the link'], ['Lifetime', '24 hours']]));
        const people = read({ mode: 'people', audience: [{ kind: 'account', accountId: 'anna' }], ttlMs: 3_600_000 });
        expect(people.title).not.toMatch(/public/i);
        expect(people.summary).toBe('Link for specific people, for 1 hour.');
        const named = read({ sessionId: undefined, ...link,
            serviceTarget: { kind: 'managed_service', managedServiceId: 'managed-a', machineId: 'worker', cwd: '/repo',
                declaration: { workspaceRefId: 'checkout', selection: { kind: 'manifest', name: 'web' } } } });
        expect(named).toMatchObject({ title: 'Share web', summary: 'Anyone with the link, for 24 hours.' });
        await preloadTranslations('de');
        setPreferredLanguageFromSettings('de');
        expect(read(link)).toMatchObject({ title: 'Link zu diesem Dienst teilen', summary: 'Alle mit dem Link, für 24 Stunden.' });
        expect(read(link).facts).toEqual(expect.arrayContaining([['Wer es öffnen kann', 'Alle mit dem Link'], ['Gültigkeitsdauer', '24 Stunden']]));
    });
    it('names the Service a Stop or Restart confirmation acts on, without inferring irreversibility', async () => {
        const target = { kind: 'managed_service', managedServiceId: 'managed-a', machineId: 'worker',
            declaration: { workspaceRefId: 'checkout', selection: { kind: 'manifest', name: 'httpPort' } } };
        const stopArgs = getActionSpec('localServices.actions.stopManaged').inputSchema.parse({ requestId: 'r1', target, action: 'stop_managed' });
        const restartArgs = getActionSpec('localServices.actions.restartManaged').inputSchema.parse({ requestId: 'r2', target, action: 'restart_managed' });
        // The request an Agent or the CLI creates carries the same Service name in its stored summary.
        expect(buildApprovalPreviewSummary(getActionSpec('localServices.actions.stopManaged'), stopArgs)).toBe('Stop httpPort.');
        expect(buildApprovalPreviewSummary(getActionSpec('localServices.actions.restartManaged'), restartArgs)).toBe('Restart httpPort.');
        // The confirmation names where the Service runs through the same Machine reference reader as other Machine Actions.
        expect(readActionApprovalSubject({ actionId: 'localServices.actions.stopManaged', actionArgs: stopArgs })).toEqual({ kind: 'machine', id: 'worker' });
        expect(readActionApprovalSubject({ actionId: 'localServices.actions.restartManaged', actionArgs: restartArgs })).toEqual({ kind: 'machine', id: 'worker' });
        const stop = presentActionApproval({ actionId: 'localServices.actions.stopManaged', actionArgs: stopArgs, subject: 'NLDW4-5-40-40' });
        expect(stop).toMatchObject({ title: 'Stop httpPort?', confirmLabel: 'Stop' });
        expect(stop.destructive).toBeFalsy();
        expect(stop.summary).toBe('This stops httpPort on NLDW4-5-40-40 now. Anything using its address loses its connection.');
        const restart = presentActionApproval({ actionId: 'localServices.actions.restartManaged', actionArgs: restartArgs, subject: 'NLDW4-5-40-40' });
        expect(restart).toMatchObject({ title: 'Restart httpPort?', confirmLabel: 'Restart' });
        expect(restart.destructive).toBeFalsy();
        expect(restart.summary).toContain('httpPort on NLDW4-5-40-40');
        // Without a known Machine the sentence stays true; without a declared name it says "this service".
        expect(presentActionApproval({ actionId: 'localServices.actions.stopManaged', actionArgs: stopArgs }).summary)
            .toBe('This stops httpPort now. Anything using its address loses its connection.');
        const unnamed = getActionSpec('localServices.actions.stopManaged').inputSchema.parse({
            requestId: 'r3', action: 'stop_managed', target: { kind: 'managed_service', managedServiceId: 'managed-b', machineId: 'worker' } });
        expect(presentActionApproval({ actionId: 'localServices.actions.stopManaged', actionArgs: unnamed }).title).toBe('Stop this service?');
        // The Action's own title (no input yet) stays the settings/catalog name.
        expect(presentActionApproval({ actionId: 'localServices.actions.stopManaged' }).title).toBe('Stop a local service');
        await preloadTranslations('fr');
        setPreferredLanguageFromSettings('fr');
        expect(presentActionApproval({ actionId: 'localServices.actions.stopManaged', actionArgs: stopArgs, subject: 'NLDW4-5-40-40' }))
            .toMatchObject({ title: 'Arrêter httpPort ?', confirmLabel: 'Arrêter' });
    });
    it('exposes literal reviewed file operands separately from their formatted approval description', () => {
        const actionArgs = { rootPath: '/repo', path: '/repo/ leading file ', content: 'aGVsbG8=' };
        const request = ApprovalRequestV2Schema.parse({ v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
            createdBy: { surface: 'agent' }, actionId: 'daemon.filesystem.writeFile', actionArgs,
            summary: 'Review file write', executionOriginV1: { v: 1, authority: 'account_automation', surface: 'cli',
                caller: { kind: 'host' }, serverId: 'home-a', sessionId: 'session-a', machineId: 'machine-a',
                actionId: 'daemon.filesystem.writeFile', requestId: 'write-a' } });
        expect(readActionApprovalReview(request).workspaceFileSource).toEqual({ rootPath: actionArgs.rootPath, path: actionArgs.path });
        expect(readActionApprovalReview({ ...request, actionArgs: {} }).workspaceFileSource).toBeNull();
        expect(readActionApprovalReview({ ...request, actionId: 'account.name.set', actionArgs: { name: 'Name' } }).workspaceFileSource).toBeNull();
    });
    it('reviews a document proposal only after its passage has been resolved', () => {
        const actionArgs = {
            target: { ref: { kind: 'doc', artifactId: 'doc-a', serverId: 'home-a' },
                revision: { headerVersion: 1, bodyVersion: 1 }, range: { start: 0, end: 3 }, quote: 'Old' },
            baseRevision: { headerVersion: 1, bodyVersion: 1 }, before: 'Old', after: 'New', reason: 'Clarify the wording',
            discussionRef: { serverId: 'home-a', discussionId: 'thread-a' }, localId: 'proposal-a',
        };
        const request = ApprovalRequestV2Schema.parse({
            v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1, createdBy: { surface: 'agent' },
            actionId: 'doc.edit.propose', actionArgs, summary: 'Propose a document edit',
            executionOriginV1: { v: 1, authority: 'account_automation', surface: 'agent', caller: { kind: 'host' },
                serverId: 'home-a', sessionId: 'session-a', machineId: 'machine-a', actionId: 'doc.edit.propose', requestId: 'proposal-a' },
        });
        expect(readActionApprovalReview(request)).toMatchObject({ simple: false, docEditProposal: actionArgs });
        expect(readActionApprovalReview({ ...request, actionArgs: { discussionRef: actionArgs.discussionRef,
            localId: actionArgs.localId, after: actionArgs.after } }).docEditProposal).toBeNull();
    });
    it('shares full-review requirements with compact approval decisions', () => {
        const requestFor = (actionId: string, actionArgs: unknown, preview?: unknown) => ApprovalRequestV2Schema.parse({
            v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1, createdBy: { surface: 'agent' },
            actionId, actionArgs, ...(preview ? { preview } : {}), summary: 'Review this request',
            executionOriginV1: { v: 1, authority: 'account_automation', surface: 'cli', caller: { kind: 'host' },
                serverId: 'home-a', sessionId: 'session-a', machineId: 'machine-a', actionId, requestId: 'request-a' },
        });
        const simple = requestFor('account.name.set', getActionSpec('account.name.set').inputSchema.parse({ name: 'Captain' }));
        expect(readActionApprovalReview(simple)).toMatchObject({ simple: true, admission: { status: 'available' } });
        const computer = requestFor('computer.capture', getActionSpec('computer.capture').inputSchema.parse({ machineId: 'machine-a' }),
            { computerApprovalDisplay: { machineDisplayName: 'Laptop', requiresTargetSelection: false,
                target: { kind: 'window', title: 'Editor' } } });
        const proposal = requestFor('machines.processes.kill', getActionSpec('machines.processes.kill').inputSchema.parse({
            machineId: 'machine-a', targets: [{ ref: 'process-a', expect: { level: 'proven' } }], tree: false,
        }));
        const prompt = requestFor('prompt_doc.update', getActionSpec('prompt_doc.update').inputSchema.parse({
            artifactId: 'doc-a', title: 'Instructions', markdown: 'New instruction',
        }));
        const capability = requestFor('session.capabilities.set', getActionSpec('session.capabilities.set').inputSchema.parse({
            sessionId: 'session-a', kind: 'skill', id: 'skill-a', state: 'on',
        }));
        const confidential = requestFor('computer.secret.fill', {
            serverId: 'home-a', sessionId: 'session-a', machineId: 'machine-a', purpose: 'Sign in', sourceId: 'source-a',
            target: { kind: 'window', displayId: ':77', pid: 123, windowId: 456 }, captureId: 'capture-a',
            geometry: { captureWidth: 1280, captureHeight: 800, nativeWidth: 1280, nativeHeight: 800,
                originX: 0, originY: 0, scaleX: 1, scaleY: 1, crop: { x: 0, y: 0, width: 1280, height: 800 } },
            field: { fieldId: 'password', focusId: 'focus-a' },
        });
        expect(readActionApprovalReview(proposal).resourceProposal).not.toBeNull();
        expect(readActionApprovalReview(prompt).promptDocUpdate).not.toBeNull();
        expect(readActionApprovalReview(capability).capabilityEnable).not.toBeNull();
        expect(readActionApprovalReview(confidential).confidential).not.toBeNull();
        for (const detailed of [computer, { ...computer, preview: undefined }, proposal, prompt, capability, confidential,
            { ...simple, actionArgs: {} }, { ...simple, status: 'rejected' as const },
        ]) expect(readActionApprovalReview(detailed).simple).toBe(false);
    });
    it('gives every approval surface the declared verb and irreversibility from the review owner', () => {
        const requestFor = (actionId: string) => ApprovalRequestV2Schema.parse({
            v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1, createdBy: { surface: 'agent' },
            actionId, actionArgs: {}, summary: 'Review this request',
            executionOriginV1: { v: 1, authority: 'account_automation', surface: 'cli', caller: { kind: 'host' },
                serverId: 'home-a', sessionId: 'session-a', machineId: 'machine-a', actionId, requestId: 'request-a' },
        });
        const irreversible = readActionApprovalReview(requestFor('plugins.trust.forget'));
        expect(irreversible.approveVerb).toBe('Forget trust');
        expect(irreversible.irreversible).toBe(true);
        // A reversible Action keeps its verb but never reads as one that cannot be undone.
        const reversible = readActionApprovalReview(requestFor('updates.batch.start'));
        expect(reversible.approveVerb).toBe('Update');
        expect(reversible.irreversible).toBe(false);
        // No declared verb leaves each surface its default word; ownership transfer
        // still requires the new owner's cooperation to undo (session-collaboration.md).
        const undeclared = readActionApprovalReview(requestFor('discussion.owner.transfer'));
        expect(undeclared.approveVerb).toBeNull();
        expect(undeclared.irreversible).toBe(true);
    });
    it('retains captured widget and plugin-page names in a request preview across locales', async () => {
        const actionArgs = { ref: { surface: { serverId: 'home', accountId: 'account', owner: {
            kind: 'pluginArea', pluginId: 'examples.widget-areas', pageId: 'overview', area: 'pinned',
        } }, instanceId: 'removed-copy' } };
        const preview = { widgetPresentation: { widgetName: 'Directory count', pageName: 'Widget areas', areaName: 'Pinned' } };
        for (const language of ['en', 'fr'] as const) {
            await preloadTranslations(language);
            setPreferredLanguageFromSettings(language);
            const presentation = presentActionApproval({ actionId: 'widgets.item.remove', actionArgs, preview });
            expect(presentation.summary).toContain('Directory count');
            expect(presentation.summary).toContain('Widget areas · Pinned');
            if (language === 'en') expect(presentation.summary).toBe('Remove “Directory count” from Widget areas · Pinned.');
        }
    });
    it("names a Machine terminal's folder by the readable path the confirming app supplies", () => {
        const actionArgs = { serverId: 'home-1', machineId: 'machine-1', terminalKey: 'machine:pane:1',
            cwd: '/home/ana/work/happier', cols: 100, rows: 24 };
        const formatPath = (path: string) => path.replace(/^\/home\/ana(?=\/)/u, '~');
        expect(presentActionApproval({ actionId: 'machines.terminal.open', actionArgs, formatPath }).summary).toContain('~/work/happier');
        // Without a known home the confirmation keeps the folder's own name, never the raw path.
        const bare = presentActionApproval({ actionId: 'machines.terminal.open', actionArgs }).summary;
        expect(bare).toContain('happier');
        expect(bare).not.toContain('/home/ana');
        // The Home only routes the request; the confirmation is about the Machine.
        expect(readActionApprovalSubject({ actionId: 'machines.terminal.open', actionArgs })).toEqual({ kind: 'machine', id: 'machine-1' });
    });

    it('leaves a workspace-sync request titled by its Action; its machine and folders read in Details', async () => {
        const actionArgs = { controllerMachineId: 'machine-1', relationshipId: 'relationship_1' };
        expect(readActionApprovalSubject({ actionId: 'workspace.sync.relationship.flush', actionArgs })).toBeUndefined();
        expect(presentActionApproval({ actionId: 'workspace.sync.relationship.flush', actionArgs }).title).toBe('Sync workspace now');
    });

    it('uses a declared localized verb and otherwise the generic approval verb regardless of subject', async () => {
        // No subject: the title is the Action's own words, so the button is the generic approval verb.
        for (const language of ['en', 'fr'] as const) {
            await preloadTranslations(language);
            setPreferredLanguageFromSettings(language);
            for (const actionId of ['machines.terminal.open', 'discussion.owner.transfer'] as const) {
                const presentation = presentActionApproval({ actionId });
                expect(presentation.confirmLabel).toBe(t('approvals.approve'));
                expect(presentation.confirmLabel).not.toBe(presentation.title);
            }
        }
        setPreferredLanguageFromSettings('en');
        // With a subject the title reads about the subject, so the button may still name the Action.
        const withSubject = presentActionApproval({ actionId: 'machines.terminal.open', subject: 'Devbox' });
        expect(withSubject.title).not.toBe(withSubject.confirmLabel);
        expect(withSubject.confirmLabel).toBe(t('approvals.approve'));
    });

    it('localizes the declared confirmation verb', async () => {
        const deletions = ['session.draft.delete', 'workflow.run.delete', 'workflow.definition.delete',
            'workflow.trigger.remove', 'artifact.delete'] as const;
        for (const actionId of deletions) {
            const presentation = presentActionApproval({ actionId });
            expect(presentation.confirmLabel).toBe('Delete');
            expect(presentation.destructive).toBe(true);
        }
        await preloadTranslations('fr');
        setPreferredLanguageFromSettings('fr');
        for (const actionId of deletions) {
            expect(presentActionApproval({ actionId }).confirmLabel).toBe('Supprimer');
        }
        // An id the catalog does not know has no Action title to borrow: the caller keeps its own default.
        expect(presentActionApproval({ actionId: 'plugin.unknown', authoredTitle: 'Do it' }).confirmLabel).toBeNull();
    });

    it.each(['en', 'fr'] as const)('asks to remove a person from a Group in words, with its consequence and a destructive Remove, in %s', async language => {
        await preloadTranslations(language);
        setPreferredLanguageFromSettings(language);
        const actionArgs = { v: 1, teamId: 'team-1', groupId: 'group-1', accountId: 'account-grace' };
        // The person removed names the request, not the Team or Group it happens in.
        expect(readActionApprovalSubject({ actionId: 'teams.groups.members.remove', actionArgs }))
            .toEqual({ kind: 'account', id: 'account-grace' });
        const confirmation = presentActionApproval({ actionId: 'teams.groups.members.remove', kind: 'confirmation',
            actionArgs, subject: 'Grace' });
        expect(confirmation).toEqual({
            title: t('teams.groups.removeMemberTitle', { name: 'Grace' }),
            summary: t('teams.groups.removeMemberBody'),
            confirmLabel: t('common.remove'),
            destructive: true,
        });
        expect(confirmation.title).not.toContain(getActionSpec('teams.groups.members.remove').title);
        // A retained request keeps its approval title, and says the same consequence.
        expect(presentActionApproval({ actionId: 'teams.groups.members.remove', actionArgs, subject: 'Grace' }).summary)
            .toBe(t('teams.groups.removeMemberBody'));
    });

    it('marks the confirm button destructive for an Action declared irreversible, and only for those', () => {
        // The draft delete declares a danger effect that the user is asked about by default.
        expect(presentActionApproval({ actionId: 'session.draft.delete' }).destructive).toBe(true);
        expect(presentActionApproval({ actionId: 'plugins.uninstall' }).destructive).toBe(true);
        // An update asks by policy, but is not declared irreversible.
        expect(presentActionApproval({ actionId: 'updates.batch.start' }).destructive).toBeFalsy();
    });

    it('uses declared irreversibility even when the UI does not ask by default', () => {
        // Explicit irreversibility applies even when the UI does not ask by default.
        expect(presentActionApproval({ actionId: 'session.delete' }).destructive).toBe(true);
        expect(presentActionApproval({ actionId: 'discussion.owner.transfer' }).destructive).toBe(true);
        for (const actionId of ['machines.terminal.open', 'session.draft.open'] as const) {
            expect(presentActionApproval({ actionId }).destructive, actionId).toBeFalsy();
        }
    });

    it('uninstalls a plugin with a destructive verb, though its data stays and it can be installed again', () => {
        expect(getActionSpec('plugins.uninstall').irreversible).toBeUndefined();
        expect(presentActionApproval({ actionId: 'plugins.uninstall', kind: 'confirmation',
            actionArgs: { pluginId: 'acme.plugin' } }).destructive).toBe(true);
    });

    it('archives a Team with a destructive verb, though a manager can restore it', () => {
        // Archiving ends members' access, so its verb is destructive like its Settings trigger; it is not declared
        // irreversible, so the confirmation never says it can't be undone.
        expect(getActionSpec('teams.archive').irreversible).toBeUndefined();
        expect(presentActionApproval({ actionId: 'teams.archive', kind: 'confirmation' }).destructive).toBe(true);
        // Restoring gives access back: not destructive.
        expect(presentActionApproval({ actionId: 'teams.restore', kind: 'confirmation' }).destructive).toBeFalsy();
    });

    it('says what Resume brings back and Refresh changes, in the reader language, without a destructive confirm', async () => {
        for (const language of ['en', 'fr'] as const) {
            await preloadTranslations(language);
            setPreferredLanguageFromSettings(language);
            const resume = presentActionApproval({ actionId: 'account.public_profile.resume', actionArgs: {} });
            expect(resume.summary, language).toBe(t('publicIdentity.profile.resumeConfirm'));
            expect(resume.title, language).toContain(t('actionPresentation.titles.account_public_profile_resume'));
            expect(resume.destructive).toBeUndefined();
        }
        setPreferredLanguageFromSettings('en');
        const refresh = presentActionApproval({ actionId: 'account.public_profile.refresh', actionArgs: {} });
        expect(refresh.summary).toBe('Your page gets fresh numbers. What it shares stays the same.');
        expect(refresh.destructive).toBeUndefined();
    });

    it('says what Unpublish withdraws and keeps, and confirms with Unpublish, in the reader language', async () => {
        for (const language of ['en', 'fr'] as const) {
            await preloadTranslations(language);
            setPreferredLanguageFromSettings(language);
            const presentation = presentActionApproval({ actionId: 'account.public_profile.unpublish', actionArgs: {} });
            expect(presentation.summary, language).toBe(t('publicIdentity.profile.unpublishConfirm'));
            expect(presentation.confirmLabel, language).toBe(t('publicIdentity.profile.unpublishTitle'));
            expect(presentation.title, language).toContain(t('actionPresentation.titles.account_public_profile_unpublish'));
            expect(presentation.destructive).toBe(true);
        }
    });

    it.each(['en', 'fr'] as const)('says what replacing the recovery key ends (%s)', async language => {
        await preloadTranslations(language);
        setPreferredLanguageFromSettings(language);
        const spec = getActionSpec('account.recoveryKey.rotate');
        const shown = presentActionApproval({ actionId: spec.id, kind: 'confirmation',
            preview: { summary: buildApprovalPreviewSummary(spec, {}) } });
        expect(shown.summary).toBe(t('settingsAccount.rotateRecoveryKeyConsequence'));
    });

    it('omits a title-only fallback while retaining a distinct authored consequence', async () => {
        for (const language of ['en', 'fr'] as const) {
            await preloadTranslations(language);
            setPreferredLanguageFromSettings(language);
            const spec = getActionSpec('session.draft.delete');
            expect(presentActionApproval({ actionId: spec.id }).summary).toBeNull();
            expect(presentActionApproval({ actionId: spec.id, authoredSummary: buildApprovalPreviewSummary(spec, {}) }).summary).toBeNull();
            expect(presentActionApproval({ actionId: spec.id, authoredSummary: 'A distinct consequence.' }).summary).toBe('A distinct consequence.');
        }
    });

    it.each(['en', 'fr'] as const)('asks whether to delete a draft as a question, naming it only by a real name, in %s', async language => {
        await preloadTranslations(language);
        setPreferredLanguageFromSettings(language);
        const actionArgs = { draftId: 'f3a1c9e2-6b7d-4e0a-9c55-2d81e4b07a19' };
        const unnamed = presentActionApproval({ actionId: 'session.draft.delete', kind: 'confirmation', actionArgs });
        expect(unnamed).toEqual({ title: t('sessionDrafts.delete.confirmTitle'), summary: null,
            confirmLabel: t('common.delete'), destructive: true });
        const named = presentActionApproval({ actionId: 'session.draft.delete', kind: 'confirmation', actionArgs, subject: 'Fix the login loop' });
        expect(named.title).toBe(t('sessionDrafts.delete.confirmTitle'));
        expect(named.summary).toBe('Fix the login loop');
    });

    it('explains the ownership-transfer consequence without exposing transport identities', () => {
        const spec = getActionSpec('discussion.owner.transfer');
        const target = { discussionId: 'opaque-discussion-id', accountId: 'opaque-successor-id' };
        const actionArgs = spec.inputSchema.parse(target);
        const input = { actionId: spec.id, actionArgs };
        const confirmation = presentActionApproval(input);
        expect(confirmation.title).toBe(spec.title);
        expect(confirmation.confirmLabel).toBe(t('approvals.approve'));
        expect(confirmation.summary).toBeTruthy();
        expect(confirmation.summary).not.toBe(`${confirmation.title}.`);
        expect(JSON.stringify(confirmation)).not.toContain(target.discussionId);
        expect(JSON.stringify(confirmation)).not.toContain(target.accountId);
        expect(presentActionApproval({ ...input, authoredSummary: buildApprovalPreviewSummary(spec, actionArgs) }))
            .toEqual(confirmation);
    });
    it('keeps the Personal Home backup clone-authority disclosure in confirmation and Inbox presentation', async () => {
        const spec = getActionSpec('relay.runtime.personal_home.backup');
        const actionArgs = spec.inputSchema.parse({ purpose: { kind: 'personal-home', canonicalServerUrl: 'http://127.0.0.1:43123' } });
        const input = { actionId: spec.id, actionArgs };
        for (const language of ['en', 'fr'] as const) {
            await preloadTranslations(language);
            setPreferredLanguageFromSettings(language);
            const confirmation = presentActionApproval(input);
            const disclosure = t('personalHome.settings.backupDisclosureBody');
            expect(confirmation.summary).toContain(disclosure);
            expect(presentActionApproval({ ...input, authoredSummary: buildApprovalPreviewSummary(spec, actionArgs) }))
                .toEqual(confirmation);
            expect(presentActionApproval({ ...input, authoredSummary: 'Export to your chosen archive.' }).summary)
                .toBe(`Export to your chosen archive.\n\n${disclosure}`);
        }
    });

    it('names a managed Create by its kind and leaves unknown facts out of its line', () => {
        const actionArgs = { selection: { kind: 'one-off', homeId: 'home', launch: {
            provider: { pluginId: 'happier.machine.lima', localId: 'lima' }, schemaVersion: 1, name: 'Build box', choices: {} },
        retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false }, enrollmentIdentity: { kind: 'guestProcess', role: 'sandbox' } };
        const summary = readApprovalPreviewSummary({ actionId: 'machines.managed.acquire', actionArgs,
            summary: 'happier.machine.lima · Size unavailable · Price unavailable · Until I delete it' },
            { actionId: 'machines.managed.acquire', actionArgs }) ?? '';
        expect(summary).not.toContain('happier.machine.lima');
        expect(summary).not.toContain('unavailable');
        expect(summary).toContain('Lima');
    });

    it('says a managed Create signs the new machine into the requester\'s account only when its review records it', () => {
        const actionArgs = { selection: { kind: 'preset', homeId: 'home', id: 'preset', revision: 1 },
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: true };
        const request = { actionId: 'machines.managed.acquire', actionArgs };
        const consequence = t('machineSignIn.consequence');
        const preview = { actionId: 'machines.managed.acquire', actionArgs, summary: 'Create managed machine' };
        expect(readApprovalPreviewSummary({ ...preview, accountSignIn: 'requester_confirms' }, request)).toContain(consequence);
        expect(readApprovalPreviewSummary(preview, request) ?? '').not.toContain(consequence);
    });

    it('names the actual Role and its catalog source for override and Reset approvals', () => {
        const roles = buildRoleCatalog({ items: [
            { roleId: 'builder', role: BUILT_IN_ROLES_V1.builder, shared: false, viewOnly: false, migratedFromV0_2: false },
            { roleId: '6780a145-8590-47fa-b294-c5a90aef4041', role: { ...BUILT_IN_ROLES_V1.builder, name: 'Payments reviewer' }, shared: false, viewOnly: false, migratedFromV0_2: false },
            { roleId: 'plugin:acme/reviewer', role: { ...BUILT_IN_ROLES_V1.reviewer, name: 'Security reviewer' }, shared: false, viewOnly: true, migratedFromV0_2: false },
            { roleId: 'shared-role', role: { ...BUILT_IN_ROLES_V1.reviewer, name: 'Team reviewer' }, shared: true, viewOnly: true, migratedFromV0_2: false },
        ], overrides: {} });
        const sourceLabels = { built_in: t('roles.settings.sourceBuiltIn'), user: t('roles.settings.sourceYours'), plugin: t('roles.settings.groupPlugins'), shared: t('roles.settings.sourceShared') };
        for (const role of roles) {
            for (const actionId of ['roles.override.set', 'roles.override.reset'] as const) {
                const presentation = presentActionApproval({ actionId, actionArgs: { roleId: role.roleId }, role });
                expect(presentation.title).toContain(role.role.name);
                expect(presentation.title).toContain(sourceLabels[role.source]);
                expect(presentation.summary).toContain(role.role.name);
                expect(presentation.summary).toContain(sourceLabels[role.source]);
            }
        }
        const role = roles[0]!;
        expect(presentActionApproval({ actionId: 'roles.override.reset', actionArgs: { roleId: 'different' }, role }).title)
            .not.toContain(role.role.name);
    });

    it('reads the canonical typed document reference and localizes both confirmation and request copy', async () => {
        await preloadTranslations('fr');
        setPreferredLanguageFromSettings('fr');
        const spec = getActionSpec('artifact.public_link.create');
        const actionArgs = spec.inputSchema.parse({ artifactId: 'release-notes' });
        expect(readActionApprovalSubject({ actionId: spec.id, actionArgs })).toEqual({ kind: 'artifact', id: 'release-notes' });
        const input = { actionId: spec.id, actionArgs, subject: 'Notes de version' };
        const confirmation = presentActionApproval(input);
        const request = presentActionApproval({ ...input, authoredSummary: buildApprovalPreviewSummary(spec, actionArgs) });
        expect(confirmation).toEqual(request);
        expect(confirmation).toEqual({ title: 'Créer un lien public pour « Notes de version » ?',
            summary: 'Toute personne disposant de ce lien pourra lire le document.',
            confirmLabel: t('approvals.approve') });
        expect(presentActionApproval({ actionId: 'artifact.delete', actionArgs: { artifactId: 'release-notes' } }).title)
            .toBe('Supprimer un document');
        expect(presentActionApproval({ actionId: 'ui.pet.choose', actionArgs: {} }).summary)
            .toBe(t('commandPalette.pets.chooseSubtitle'));
    });

    it('keeps authored plugin titles and summaries, even when they match first-party English copy', async () => {
        await preloadTranslations('fr');
        setPreferredLanguageFromSettings('fr');
        expect(presentActionApproval({ actionId: 'acme.publisher/actions/publish', authoredTitle: 'Create document public link',
            authoredSummary: 'Make a link that lets anyone who has it read a document.' }))
            .toEqual({ title: 'Create document public link', summary: 'Make a link that lets anyone who has it read a document.', confirmLabel: null });
        expect(presentActionApproval({ actionId: 'artifact.public_link.create', authoredSummary: 'My own explanation' }).summary)
            .toBe('My own explanation');
    });

    it('names the field and the value of a Browser step, and never a raw selector', () => {
        const title = (kind: string, payload: Record<string, unknown>) =>
            presentActionApproval({ actionId: `browser.automation.${kind}`, actionArgs: { browserSessionId: 'browser', viewId: 'view', payload } }).title;
        expect(title('setValue', { locator: 'role=textbox[name="Name"]', value: 'Nora' })).toBe(`${t('browserTool.present.filledIn', { target: 'Name' })} · Nora`);
        expect(title('setValue', { locator: '#name', value: 'Nora' })).toBe(`${t('browserTool.present.filled')} · Nora`);
        expect(title('tap', { locator: 'role=button[name="Next"]' })).toBe(t('browserTool.present.clicked', { target: 'Next' }));
        expect(title('tap', { locator: 'role=link[name="New request"]' })).toBe('Open the link New request');
        expect(title('tap', { locator: { kind: 'role', role: 'link', name: 'New request' } })).toBe('Open the link New request');
        // An address nobody can read names nothing, and the step still says what it does.
        expect(title('tap', { locator: 'a' })).toBe(t('browserTool.present.clickedPage'));
        expect(title('scroll', { deltaY: 300 })).toBe(t('browserTool.present.scrolled'));
    });

    it('asks about a waiting message in the words of its own button', () => {
        const actionArgs = { sessionId: 'session', serverId: 'home', localId: 'automation:run:1' };
        expect(presentActionApproval({ actionId: 'session.pending.markHandled', kind: 'confirmation', actionArgs })).toMatchObject({
            title: t('session.pendingMessages.markHandledConfirm.title'), summary: t('session.pendingMessages.markHandledConfirm.body'),
            confirmLabel: t('session.pendingMessages.actions.markHandled') });
        expect(presentActionApproval({ actionId: 'session.pending.dismiss', kind: 'confirmation', actionArgs })).toMatchObject({
            title: t('session.pendingMessages.discardConfirm.title'), summary: t('session.pendingMessages.discardConfirm.body'),
            confirmLabel: t('common.discard') });
        expect(presentActionApproval({ actionId: 'session.pending.sendAsNew', kind: 'confirmation', actionArgs })).toMatchObject({
            title: t('session.pendingMessages.sendAsNewConfirm.title'), summary: t('session.pendingMessages.sendAsNewConfirm.body'),
            confirmLabel: t('session.pendingMessages.actions.sendAgain') });
        // The person never reads the message's id as a detail.
        expect(describeApprovalActionFields({ actionId: 'session.pending.sendAsNew', actionArgs }).rows)
            .toContainEqual(expect.objectContaining({ path: 'localId', technical: true }));
    });
});
