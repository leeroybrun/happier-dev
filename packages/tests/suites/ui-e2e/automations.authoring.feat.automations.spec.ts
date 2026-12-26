import { test, expect, type Locator, type Page } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { delimiter, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import type {
    AutomationDefinitionListItem,
    AutomationDefinitionListResponse,
    AutomationV3RunListItem,
    AutomationV3RunListResponse,
} from '@happier-dev/protocol';

import { createRunDirs } from '../../src/testkit/runDir';
import { reserveAvailablePort } from '../../src/testkit/network/reserveAvailablePort';
import { resolveTestDbProvider, startServerLight, type StartedServer } from '../../src/testkit/process/serverLight';
import { resolveUiWebBeforeAllTimeoutMs, startUiWeb, type StartedUiWeb } from '../../src/testkit/process/uiWeb';
import { startTestDaemon, type StartedDaemon } from '../../src/testkit/daemon/daemon';
import { authenticateAndStartDaemon } from '../../src/testkit/uiE2e/authenticateAndStartDaemon';
import { fakeClaudeFixturePath } from '../../src/testkit/fakeClaude';
import {
    releaseFakeClaudeRuntimeContinuityTurn,
    waitForFakeClaudeRuntimeContinuityEffect,
} from '../../src/testkit/providers/fakeClaudeContinuity';
import {
    createSessionFromNewSessionComposer,
    openNewSessionMachineSelection,
    selectCurrentPathCheckoutIfPresent,
    visibleNewSessionComposer,
} from '../../src/testkit/uiE2e/createSessionFromNewSessionComposer';
import { gotoDomContentLoadedWithRetries, normalizeLoopbackBaseUrl } from '../../src/testkit/uiE2e/pageNavigation';
import { ensureAccountReadyForConnect } from '../../src/testkit/uiE2e/ensureAccountReadyForConnect';
import { enableEnhancedSessionWizard } from '../../src/testkit/uiE2e/enableEnhancedSessionWizard';
import { runCliJson } from '../../src/testkit/uiE2e/cliJson';
import { SESSION_SPAWN_NEW_ACTION_ID_V1, type ActionId } from '@happier-dev/protocol/actions/actionIds';
import { readActionFailurePresentationV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { FeaturesResponseSchema } from '@happier-dev/protocol';
import { ProjectSourceRepositorySelectorV1Schema, ProjectSourcesReadOutputV1Schema, ProjectSourcesUpdateInputV1Schema } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { DEPLOYMENT_DEPLOY_ACTION_ID_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { ApprovalQueueListResultV1Schema, ApprovalRequestGetResultV1Schema } from '@happier-dev/protocol/approvals/approvalRequestPublicRead';
import { AUTOMATION_ACTION_INDEX_HTTP_PATH_V1 } from '@happier-dev/protocol/actions/executor/actionAutomationAdmission';
import { prepareAutomationsEverywhereDeployment } from '../../src/testkit/automationsEverywhereDeployment';
import { createOwnServerDockerBoundary } from '../../../../apps/cli/src/deployments/targets/ownServer/ownServerDeployment.testkit';
import { connectStdioMcp, parseToolJson } from '../../src/testkit/externalMcp';
import { repoRootDir } from '../../src/testkit/paths';
import { CurrentUiContextSnapshotV1Schema } from '@happier-dev/protocol/plugins/ui/currentUiContext';
import { WorkflowDefinitionCreateResultV1Schema, WorkflowDefinitionGetResultV1Schema, WorkflowDefinitionListResultV1Schema, WorkflowRunListResultV1Schema,
    type WorkflowDefinitionCreateRequestV1 } from '@happier-dev/protocol/workflows/actionsV1';
import { WorkflowDefinitionEditResultV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { WorkflowTriggerListResultV1Schema, WorkflowTriggerWriteResultV1Schema } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';
import { ActionApprovalRequestCreatedResultSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { TeamSummaryV1Schema } from '@happier-dev/protocol/teams/projections';
import { readAccountIdFromToken } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { ArtifactAccessGrantsListResponseV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { ActionPolicyOutputSchemas } from '@happier-dev/protocol/actions/actionPolicyActionFamily';
import { SessionSpawnNewActionResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { readCliAccessKey, accountScopedCryptoMaterialFromCliAccessKey } from '../../src/testkit/cliAccessKey';
import { fetchSessionMetadataV2 } from '../../src/testkit/sessionHandoffMetadata';
import { fetchSessionV2 } from '../../src/testkit/sessions';
import { PROJECT_SESSION_DEFAULTS_GET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { ProjectSessionDefaultsGetOutputV1Schema } from '@happier-dev/protocol/projects/loadManagedSessionDefaultsContextV1';
import { execGit, initGitRepo } from '../../src/testkit/uiE2e/gitRepoFixtures';
import type { QualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { claimTestHomeOwner } from '../../src/testkit/homeOwner';
import { isTerminalAutomationRunStateV3 } from '@happier-dev/protocol/automations/automationRunStateV3';
import { WorkflowEventsListOutputV1Schema } from '@happier-dev/protocol/actions/specs/workflowEvents';
import { OpenProjectResultV1Schema } from '@happier-dev/protocol/projects/openProjectV1';
import { automationSubjectKeyV1 } from '@happier-dev/protocol/automations/automationSubjectV1';
import { PluginEventAutomationSetupResultV1Schema } from '@happier-dev/protocol/automations/automationEventSetupResultV1';
import { DEPLOYMENT_RECEIPT_EVENT_REFS_V1 } from '@happier-dev/protocol/deployments/deploymentReceiptEventsV1';

const run = createRunDirs({ runLabel: 'ui-e2e' });

/** Setup and arrival-point reads use the paired person's ordinary CLI Action entry. */
async function invokeP04Action(
    context: Readonly<{ testDir: string; cliHomeDir: string; serverUrl: string; uiBaseUrl: string }>,
    label: string,
    actionId: ActionId | QualifiedPluginActionId,
    input: unknown,
    target?: Readonly<{ machineId: string; projectDirectory?: string }>,
    options?: Readonly<{ approve?: boolean }>,
) {
    const approve = options?.approve ?? true;
    return runCliJson({ testDir: context.testDir, cliHomeDir: context.cliHomeDir,
        serverUrl: context.serverUrl, webappUrl: context.uiBaseUrl, label,
        env: { ...process.env, HAPPIER_E2E_PROVIDER_USE_CLI_SOURCE_ENTRYPOINT: '1' },
        launchOptions: { preferSourceEntrypoint: true, skipSharedDepsBuild: true },
        args: ['actions', 'invoke', actionId, '--input-json', JSON.stringify(input),
            ...(approve ? ['--yes'] : []), '--json',
            '--server-id', context.serverUrl,
            ...(target ? ['--machine-id', target.machineId,
                ...(target.projectDirectory ? ['--project-directory', target.projectDirectory] : [])] : [])],
        acceptedExitCodes: [0, 1],
    });
}

/** Discover opaque UI addresses from the mounted person-facing surface, then use ordinary reverse dispatch. */
async function invokeP04MountedCommand(context: Parameters<typeof invokeP04Action>[0], label: string, title: RegExp) {
    const read = await invokeP04Action(context, `${label}-read`, 'ui.current_context.read', {});
    expect(read.ok, JSON.stringify(read)).toBe(true);
    const commands = CurrentUiContextSnapshotV1Schema.parse(read.data).commands.filter(command => title.test(command.title));
    expect(commands, `Expected one mounted ${title} command`).toHaveLength(1);
    const invoked = await invokeP04Action(context, label, 'ui.current_context.command.invoke', { commandId: commands[0]!.id });
    expect(invoked.ok, JSON.stringify(invoked)).toBe(true);
}

function getVisibleSessionComposer(page: Page) {
    return page.locator('[data-testid="session-composer-input"]:visible');
}

/** Fixture creation uses the same public Action and response schema as the saved editor. */
async function createP04Workflow(
    context: Parameters<typeof invokeP04Action>[0],
    label: string,
    title: string,
    definition: WorkflowDefinitionCreateRequestV1['definition'],
) {
    const created = await invokeP04Action(context, label, 'workflow.definition.create', {
        definitionId: randomUUID(), metadata: { title }, definition,
    } satisfies WorkflowDefinitionCreateRequestV1);
    expect(created.ok, JSON.stringify(created)).toBe(true);
    return WorkflowDefinitionCreateResultV1Schema.parse(created.data);
}

async function clickLocatorWithFallback(locator: Locator): Promise<void> {
    try {
        await locator.click({ timeout: 15_000 });
    } catch {
        await locator.click({ timeout: 15_000, force: true });
    }
}

async function ensureAriaCheckedWithHydrationRetry(page: Page, toggle: Locator, timeoutMs = 60_000) {
    await expect(toggle).toHaveCount(1, { timeout: timeoutMs });
    // `applySettingsLocalDelta` drops writes before Account settings finish hydrating.
    await expect.poll(async () => {
        if ((await toggle.getAttribute('aria-checked')) === 'true') return true;
        await toggle.click({ timeout: 5_000 }).catch(() => {});
        await page.waitForTimeout(1_000);
        return (await toggle.getAttribute('aria-checked')) === 'true';
    }, { timeout: timeoutMs, intervals: [500, 1_000, 1_500] }).toBe(true);
}

async function ensureSettingsSwitchEnabled(page: Page, testId: string, timeoutMs = 60_000) {
    const toggle = page.getByRole('switch').filter({ has: page.getByTestId(testId) });
    await ensureAriaCheckedWithHydrationRetry(page, toggle, timeoutMs);
}

async function enableAutomationsInSettings(params: Readonly<{ baseUrl: string; page: Page }>) {
    await gotoDomContentLoadedWithRetries(params.page, `${params.baseUrl}/settings/session?happier_hmr=0`, 180_000);
    await ensureAriaCheckedWithHydrationRetry(params.page, params.page.getByTestId('settings-session-startWith:wizard'), 180_000);
    await enableEnhancedSessionWizard({ page: params.page, baseUrl: params.baseUrl, timeoutMs: 180_000 });
    await gotoDomContentLoadedWithRetries(params.page, `${params.baseUrl}/settings/session/composer?happier_hmr=0`, 180_000);
    await ensureAriaCheckedWithHydrationRetry(params.page, params.page.getByTestId('settings-new-session-presentation:screen'), 180_000);
    await ensureAriaCheckedWithHydrationRetry(params.page, params.page.getByTestId('settings-new-session-after-send:open'), 180_000);
    await gotoDomContentLoadedWithRetries(params.page, `${params.baseUrl}/settings/features?happier_hmr=0`, 180_000);
    await ensureSettingsSwitchEnabled(params.page, 'settings-feature-experiments-toggle', 90_000);
    await ensureSettingsSwitchEnabled(params.page, 'settings-feature-toggle-workflows', 90_000);
}


async function selectMachineForNewSession(params: Readonly<{
    page: Page;
    uiBaseUrl: string;
    machineId: string;
}>) {
    const selectionResult = await openNewSessionMachineSelection({ page: params.page, uiBaseUrl: params.uiBaseUrl });

    if (selectionResult === 'picker_open') {
        const exact = params.page.locator(
            `[data-testid="new-session-machine:${params.machineId}"], [data-testid="new-session-machine-option:${params.machineId}"]`,
        );
        const anyOption = params.page.locator(
            '[data-testid^="new-session-machine:"], [data-testid^="new-session-machine-option:"]',
        );

        await expect.poll(async () => await anyOption.count(), { timeout: 120_000 }).toBeGreaterThan(0);
        if (await exact.count()) {
            await clickLocatorWithFallback(exact.first());
        } else {
            await clickLocatorWithFallback(anyOption.first());
        }
    }

    await params.page.waitForURL((url: URL) => url.pathname.endsWith('/new'), { timeout: 60_000 });
    await expect(params.page.getByTestId('new-session-composer-input')).toHaveCount(1, { timeout: 180_000 });
}

/** Open `/new` via the machine page so `machineAgents` finishes checking before composer Send. */
async function startP04ComposerSession(params: Readonly<{
    page: Page;
    uiBaseUrl: string;
    serverId: string;
    machineId: string;
    prompt: string;
}>): Promise<Readonly<{ sessionId: string; sessionHref: string }>> {
    const { page, uiBaseUrl, serverId, machineId, prompt } = params;
    await gotoDomContentLoadedWithRetries(
        page,
        `${uiBaseUrl}/machines/${encodeURIComponent(machineId)}?serverId=${encodeURIComponent(serverId)}&happier_hmr=0`,
        180_000,
    );
    // The Overview's Setup tile opens the Agents & tools tab in place; the page header (Start session) stays on every tab.
    const agentsTile = page.getByTestId('machine-setup-tile-agents');
    await expect(agentsTile).toBeVisible({ timeout: 60_000 });
    await agentsTile.click();
    await expect(page.getByTestId('machine-agents.checkAgain')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('machine-agents.claude')).toContainText(/Ready/i, { timeout: 60_000 });
    const startSession = page.getByTestId('machine-detail-start-session');
    await expect(startSession).toBeEnabled({ timeout: 60_000 });
    await startSession.click();
    await page.waitForURL((url: URL) => url.pathname.endsWith('/new'), { timeout: 60_000 });
    const composer = visibleNewSessionComposer(page);
    await expect(composer).toHaveCount(1, { timeout: 60_000 });
    await selectCurrentPathCheckoutIfPresent(page);
    await composer.fill(prompt);
    const wizardHost = page.getByTestId('new-session-wizard-composer-keyboard-host');
    const sendButton = (await wizardHost.count()) > 0
        ? wizardHost.getByTestId('new-session-composer-send').first()
        : page.locator('[data-testid="new-session-composer-send"]:not([disabled])').first();
    await expect(sendButton).toBeEnabled({ timeout: 60_000 });
    await sendButton.click();
    const sessionComposerTextarea = page.locator('textarea[data-testid="session-composer-input"]:visible');
    const sessionComposer = page.getByTestId('session-composer-input');
    const confirmCreate = page.getByTestId('actions.confirmation-review.decision-approve')
        .or(page.getByRole('dialog').getByRole('button', { name: 'Create Session', exact: true }))
        .filter({ visible: true })
        .first();
    let confirmedCreate = false;
    const deadlineMs = Date.now() + 180_000;
    while (Date.now() < deadlineMs) {
        if ((await sessionComposerTextarea.count()) > 0 || (await sessionComposer.count()) > 0) break;
        if (!confirmedCreate && (await confirmCreate.isVisible().catch(() => false))) {
            const clicked = await confirmCreate.click({ timeout: 15_000 }).then(() => true, () => false);
            if (clicked) confirmedCreate = true;
        }
        await page.waitForTimeout(250);
    }
    if ((await sessionComposerTextarea.count()) === 0 && (await sessionComposer.count()) === 0) {
        await expect(sessionComposer).toHaveCount(1, { timeout: 1 });
    }
    const sessionHref = page.url();
    const parts = new URL(sessionHref).pathname.split('/').filter(Boolean);
    const sessionId = parts[0] === 'session' ? parts[1] : null;
    if (!sessionId) throw new Error(`Failed to parse created session id from url: ${sessionHref}`);
    return { sessionId, sessionHref };
}

async function readAuthTokenFromBrowserStorage(page: Page): Promise<string> {
    const token = await page.evaluate(() => {
        for (let index = 0; index < localStorage.length; index += 1) {
            const key = localStorage.key(index);
            if (!key?.startsWith('auth_credentials')) continue;
            const raw = localStorage.getItem(key);
            if (!raw) continue;
            try {
                const parsed = JSON.parse(raw) as { token?: unknown };
                if (typeof parsed.token === 'string' && parsed.token.trim()) {
                    return parsed.token.trim();
                }
            } catch {
                // ignore malformed storage entries and keep scanning
            }
        }
        return null;
    });

    if (typeof token === 'string' && token.trim()) {
        return token.trim();
    }
    throw new Error('Failed to read auth token from browser storage');
}

async function readMachineIdFromCliAuthLoginStdout(stdoutPath: string): Promise<string> {
    const stdout = (await readFile(stdoutPath, 'utf8')).replaceAll(/\u001b\[[0-9;]*m/g, '');
    const match = stdout.match(/Machine ID:\s*([^\s]+)/);
    if (match?.[1]) {
        return match[1].trim();
    }
    throw new Error(`Failed to read machine id from CLI auth login stdout: ${stdoutPath}`);
}

async function getJson<T>(params: Readonly<{
    baseUrl: string;
    token: string;
    path: string;
}>): Promise<T> {
    const response = await fetch(`${params.baseUrl}${params.path}`, {
        headers: {
            Authorization: `Bearer ${params.token}`,
        },
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
        throw new Error(`Request failed (${response.status}) ${params.path}: ${JSON.stringify(payload)}`);
    }
    return payload as T;
}

type PersistedAutomationListItem = AutomationDefinitionListItem;
type PersistedAutomationRunRow = AutomationV3RunListItem;
type SessionMessagesResponse = Readonly<{
    messages: ReadonlyArray<Readonly<{
        localId: string | null;
        content: unknown;
    }>>;
}>;

function requirePollResult<T>(value: T | null, message: string): T {
    if (value === null) {
        throw new Error(message);
    }
    return value;
}

async function listPersistedAutomations(params: Readonly<{
    baseUrl: string;
    token: string;
}>): Promise<ReadonlyArray<PersistedAutomationListItem>> {
    const response = await getJson<AutomationDefinitionListResponse>({
        baseUrl: params.baseUrl,
        token: params.token,
        path: '/v3/automations',
    });
    return response.automations;
}

async function listPersistedAutomationRuns(params: Readonly<{
    baseUrl: string;
    token: string;
    automationId: string;
}>): Promise<ReadonlyArray<PersistedAutomationRunRow>> {
    const response = await getJson<AutomationV3RunListResponse>({
        baseUrl: params.baseUrl,
        token: params.token,
        path: `/v3/automations/${params.automationId}/runs?limit=20`,
    });
    return response.runs;
}

async function listSessionMessages(params: Readonly<{
    baseUrl: string;
    token: string;
    sessionId: string;
}>): Promise<SessionMessagesResponse> {
    return await getJson<SessionMessagesResponse>({
        baseUrl: params.baseUrl,
        token: params.token,
        path: `/v1/sessions/${encodeURIComponent(params.sessionId)}/messages?limit=100`,
    });
}

async function expectPersistedAutomation(params: Readonly<{
    baseUrl: string;
    token: string;
    name: string;
    targetType: 'newSession' | 'existingSession';
    existingSessionId?: string;
    expectedTriggers?: ReadonlyArray<Readonly<{ id: string; kind: string; everyMs: number | null }>>;
}>): Promise<string> {
    let persistedAutomationId: string | null = null;
    await expect.poll(async () => {
        const automations = await listPersistedAutomations({
            baseUrl: params.baseUrl,
            token: params.token,
        });
        const found = automations.find((automation) => automation.name === params.name);
        persistedAutomationId = found?.id ?? null;
        if (!found) return null;
        return {
            name: found.name,
            targetType: found.targetType,
            ...(params.existingSessionId !== undefined
                ? { existingSessionId: found.existingSessionId }
                : {}),
            triggers: found.triggers.map((trigger) => ({
                id: trigger.id,
                kind: trigger.kind,
                everyMs: trigger.kind === 'schedule' && trigger.schedule.kind === 'interval' ? trigger.schedule.everyMs : null,
            })),
        };
    }, { timeout: 60_000 }).toEqual({
        name: params.name,
        targetType: params.targetType,
        ...(params.existingSessionId !== undefined
            ? { existingSessionId: params.existingSessionId }
            : {}),
        triggers: params.expectedTriggers ?? [],
    });
    if (persistedAutomationId === null) {
        throw new Error(`Automation ${params.name} was not persisted`);
    }
    return persistedAutomationId;
}

async function addScheduleTrigger(page: Page): Promise<string> {
    const rows = page.locator('[data-testid^="automation-trigger-row-"]');
    const previousCount = await rows.count();
    await page.getByTestId('automation-trigger-add').click();
    await page.getByTestId('automation-trigger-kind-schedule').click();
    await expect(rows).toHaveCount(previousCount + 1, { timeout: 30_000 });
    const testId = await rows.nth(previousCount).getAttribute('data-testid');
    if (!testId?.startsWith('automation-trigger-row-')) {
        throw new Error('Plural Automation editor did not expose the new trigger identity');
    }
    await page.getByTestId('automation-trigger-editor-done').click();
    return testId.slice('automation-trigger-row-'.length);
}

async function submitAutomationViaComposer(params: Readonly<{
    page: Page;
    testId: 'new-session-composer-send' | 'session-composer-send';
    expectedPathname: string;
}>) {
    const submit = params.page.getByTestId(params.testId);
    await expect(submit).toBeEnabled({ timeout: 60_000 });

    const [response] = await Promise.all([
        params.page.waitForResponse((candidate) => {
            try {
                return candidate.request().method() === 'POST'
                    && new URL(candidate.url()).pathname === '/v3/automations';
            } catch {
                return false;
            }
        }, { timeout: 60_000 }),
        params.page.waitForURL((url) => url.pathname === params.expectedPathname, { timeout: 60_000 }),
        submit.click(),
    ]);

    expect(response.ok()).toBe(true);
}

/** One independently identified trigger row id from its stable row testID. */
function triggerIdFromRowTestId(rowTestId: string | null): string {
    if (!rowTestId?.startsWith('automation-trigger-row-')) {
        throw new Error('Automation editor did not expose the trigger identity');
    }
    return rowTestId.slice('automation-trigger-row-'.length);
}

async function saveAutomationEditorViaSubmit(params: Readonly<{
    page: Page;
    automationId: string;
}>): Promise<void> {
    const [response] = await Promise.all([
        params.page.waitForResponse((candidate) => {
            try {
                return candidate.request().method() === 'PUT'
                    && new URL(candidate.url()).pathname === `/v3/automations/${params.automationId}`;
            } catch {
                return false;
            }
        }, { timeout: 60_000 }),
        params.page.getByTestId('automation-editor-submit').click(),
    ]);
    expect(response.ok()).toBe(true);
}

test.describe('ui e2e: automations authoring', () => {
    test.describe.configure({ mode: 'default' });

    const suiteDir = run.testDir('automations-authoring-suite');
    const cliHomeDir = resolve(join(suiteDir, 'cli-home'));

    let server: StartedServer | null = null;
    let ui: StartedUiWeb | null = null;
    let uiBaseUrl: string | null = null;
    let daemon: StartedDaemon | null = null;
    let homeSelfServiceReady = false;
    const p04Daemons: StartedDaemon[] = [];

    /** Real Account, source-loaded browser and daemon; each case keeps its own credentials. */
    async function startP04AuthoringCase(page: Page, label: string, extraEnv: NodeJS.ProcessEnv = {}) {
        if (!server || !uiBaseUrl) throw new Error('missing server/ui fixtures');
        const testDir = resolve(join(suiteDir, label));
        const caseCliHomeDir = resolve(join(testDir, 'cli-home'));
        await mkdir(caseCliHomeDir, { recursive: true });
        await writeFile(resolve(join(caseCliHomeDir, 'AGENTS.md')), '# UI e2e fixture\n', 'utf8');
        await page.setViewportSize({ width: 1440, height: 900 });
        const caseDaemon = await authenticateAndStartDaemon({
            page,
            testDir,
            cliHomeDir: caseCliHomeDir,
            serverUrl: server.baseUrl,
            uiBaseUrl,
            allowStoredCredentialsWithoutReady: true,
            beforeTerminalConnect: async (authenticatedPage) => {
                await expect.poll(async () => {
                    const token = await readAuthTokenFromBrowserStorage(authenticatedPage).catch(() => null);
                    if (token) return token;
                    await ensureAccountReadyForConnect({
                        page: authenticatedPage,
                        timeoutMs: 2_000,
                        clickCreateAccount: true,
                    }).catch(() => {});
                    return await readAuthTokenFromBrowserStorage(authenticatedPage).catch(() => null);
                }, { timeout: 120_000, intervals: [500, 1_000, 1_500] }).not.toBeNull();
            },
            extraEnv: {
                HOME: caseCliHomeDir, HAPPIER_CLAUDE_PATH: fakeClaudeFixturePath(),
                HAPPIER_E2E_FAKE_CLAUDE_LOG: resolve(join(testDir, 'fake-claude.jsonl')),
                ...extraEnv,
            },
        });
        p04Daemons.push(caseDaemon);
        const accessKey = await readCliAccessKey(caseCliHomeDir);
        if (!accessKey) throw new Error('missing paired fixture credentials');
        const { token } = accessKey;
        if (!homeSelfServiceReady) {
            const accountId = readAccountIdFromToken(token);
            if (!accountId) throw new Error('missing Home claim account identity');
            const claim = await claimTestHomeOwner({
                server,
                accountId,
                dbProvider: resolveTestDbProvider(process.env, { fallbackProvider: 'sqlite' }),
                env: process.env,
            });
            expect(claim.result.status).toBe('claimed');
            const policyReply = await invokeP04Action(
                { testDir, cliHomeDir: caseCliHomeDir, serverUrl: server.baseUrl, uiBaseUrl },
                'p04-self-service-teams',
                'home.policy.set',
                { expectedRevision: 0, teamCreationPolicy: 'self_service' },
            );
            expect(policyReply.ok, JSON.stringify(policyReply)).toBe(true);
            homeSelfServiceReady = true;
        }
        const machineId = await readMachineIdFromCliAuthLoginStdout(resolve(join(testDir, 'cli.auth.login.stdout.log')));
        await enableAutomationsInSettings({ page, baseUrl: uiBaseUrl });
        return { serverUrl: server.baseUrl, uiBaseUrl, token, machineId, cliHomeDir: caseCliHomeDir,
            testDir, daemon: caseDaemon };
    }

    /** Saved deployment receipts supply real declared Event operands and repeated arrivals. */
    async function startP04DeploymentEventsCase(page: Page, label: string) {
        const toolsDir = resolve(join(suiteDir, `${label}-tools`));
        const docker = await createOwnServerDockerBoundary(toolsDir);
        const context = await startP04AuthoringCase(page, label, { PATH: `${toolsDir}${delimiter}${process.env.PATH ?? ''}` });
        const features = FeaturesResponseSchema.parse(await getJson({
            baseUrl: context.serverUrl, token: context.token, path: '/v1/features/authenticated',
        }));
        const serverId = features.capabilities.serverIdentity.serverIdentityId;
        if (!serverId) throw new Error('Home identity is unavailable');
        expect(features.homeConnectionDescriptor?.homeServerIdentityId, 'Fixture publishes its exact Home descriptor').toBe(serverId);
        let invocationNumber = 0;
        async function invoke(actionId: ActionId, input: unknown) {
            const reply = await invokeP04Action(context, `${label}-${++invocationNumber}`, actionId, input);
            if (!reply.ok) throw new Error(`${actionId}: ${JSON.stringify(reply.error)}`);
            return reply.data;
        }
        const source = ProjectSourcesReadOutputV1Schema.parse(await invoke('projects.sources.create', {
            serverId, name: `${label} receipt source`, requestKey: randomUUID(),
        }));
        if (!source.ok) throw new Error(source.error);
        const deployment = await prepareAutomationsEverywhereDeployment({ serverId, projectSourceId: source.source.id,
            machine: { homeDir: context.cliHomeDir, target: { machineId: context.machineId } }, docker, invoke });
        const catalog = WorkflowEventsListOutputV1Schema.parse(await invoke('workflow.events.list', { machineId: context.machineId, serverId }));
        const event = catalog.events.find(row => row.event.identity.pluginId === DEPLOYMENT_RECEIPT_EVENT_REFS_V1.failed.pluginId
            && row.event.identity.localId === DEPLOYMENT_RECEIPT_EVENT_REFS_V1.failed.localId);
        if (!event?.observationBinding) throw new Error('Saved deployment receipt observer unavailable');
        const configured = await invokeP04Action(context, `${label}-configure-source`, 'action.invoke', {
            action: event.setupAction.identity, expectedContributorOccurrenceId: event.setupAction.occurrenceId,
            input: { v: 1, ...deployment },
        }, { machineId: context.machineId, projectDirectory: context.cliHomeDir });
        expect(configured.ok, JSON.stringify(configured)).toBe(true);
        const enrollment = PluginEventAutomationSetupResultV1Schema.parse(configured.data);
        const selection = WorkflowTriggerWriteResultV1Schema.parse(await invoke('workflow.trigger.add', {
            observationOnly: { kind: 'observationOnly' },
            trigger: { kind: 'pluginEvent', enabled: true, eventRef: event.event.identity,
                sourceInstanceId: enrollment.sourceInstanceId, sourceContractVersion: enrollment.sourceContractVersion,
                sourceConfig: enrollment.sourceConfig, displayLabel: enrollment.displayLabel,
                observationTransport: { kind: 'checkpointedPull', watcherMaterializationRef: event.observationBinding.materializationRef },
                subject: { kind: 'environment', serverId, environmentId: deployment.environmentId },
                filter: null, maximumObservationAgeMs: null } }));
        await docker.setActivationCommandFailure(true);
        return { context, serverId, event,
            arrive: async () => {
                const startingAt = Date.now();
                const result = await invokeP04Action(context, `${label}-arrival-${++invocationNumber}`,
                    DEPLOYMENT_DEPLOY_ACTION_ID_V1, deployment);
                expect(result.ok, 'Native Deploy is expected to fail in this fixture').toBe(false);
                await expect.poll(async () => {
                    const status = WorkflowTriggerListResultV1Schema.parse(await invoke('workflow.trigger.list', {
                        automationId: selection.set.automationId,
                    })).sets[0]?.triggers.find(trigger => trigger.id === selection.triggerId);
                    return status?.kind === 'pluginEvent' ? status.sourceStatus?.lastObservedAt ?? 0 : 0;
                }, { message: 'The saved exact Environment watcher observed the native Deployment failure', timeout: 180_000 })
                    .toBeGreaterThanOrEqual(startingAt);
            } };
    }

    async function selectP04DeploymentFailure(page: Page, sourceName: string, { discardDraft = false } = {}) {
        const rows = page.locator('[data-testid^="workflows-column:events:row:"]');
        await rows.getByText(sourceName, { exact: true }).first().click();
        if (discardDraft) {
            await page.getByRole('dialog', { name: 'Discard changes', exact: true })
                .getByRole('button', { name: 'Discard', exact: true }).click();
        }
        await expect(page.getByTestId('workflow-events:detail:carries:result')).toContainText('Failed');
        await expect(page.getByTestId('workflow-events:detail:open')).toBeVisible();
    }

    async function openP04DeploymentFailure(page: Page, sourceName: string, arrive: () => Promise<void>) {
        await expect(page.getByTestId('workflows-column:events:listening:live')).toBeVisible();
        await arrive();
        await selectP04DeploymentFailure(page, sourceName);
    }

    async function configureP04DeploymentTrigger(page: Page, machineId: string, surface: 'workflow-editor' | 'workflow-builder') {
        await page.getByTestId(`${surface}-sentence-machine`).click();
        await page.getByTestId(`${surface}-sentence-machine-option:${machineId}`).click();
        await page.locator(`[data-testid^="${surface}-sentence-trigger:new:"][data-testid$="-detail"]`).click();
        await page.locator(`[data-testid^="${surface}-trigger:new:"][data-testid$="-configure-event"]`)
            .and(page.getByRole('button', { name: 'Source: Set up', exact: true })).click();
        await page.getByTestId('automation-event-configure-source').click();
        const submitSetup = page.getByTestId('plugin-contributed-action-form-submit').filter({ visible: true });
        const done = page.getByTestId('automation-plugin-event-done');
        const ready = page.locator('[data-testid="automation-plugin-event-done"]:not([aria-disabled="true"]):not([disabled]):visible');
        await expect(submitSetup.or(ready).first()).toBeVisible();
        if (await submitSetup.isVisible()) await submitSetup.click();
        await done.click();
        // The Configure Event surface closes on Done. Leave the sentence builder
        // open so its next interaction still edits the same draft.
    }

    async function addP04Action(page: Page, surface: 'workflow-editor' | 'workflow-builder', actionId: ActionId) {
        await page.getByTestId(`${surface}-sentence-add-step`).click();
        await page.getByRole('combobox', { name: 'Search', exact: true }).fill(actionId);
        await page.locator(`[data-testid$=":option:${surface}-sentence-add-step-menu-action:${actionId}"]`).click();
    }

    async function readP04Runs(context: Parameters<typeof invokeP04Action>[0], label: string, automationId: string) {
        const response = await invokeP04Action(context, label, 'workflow.run.list', { automationId });
        expect(response.ok).toBe(true);
        return WorkflowRunListResultV1Schema.parse(response.data).runs;
    }

    async function waitForP04Run(
        page: Page, context: Parameters<typeof invokeP04Action>[0], serverId: string, label: string, automationId: string,
    ) {
        const readRuns = () => readP04Runs(context, label, automationId);
        let run: Awaited<ReturnType<typeof readRuns>>[number] | undefined;
        let approvalId: string | undefined;
        await expect.poll(async () => {
            const runs = await readRuns();
            expect(runs.length).toBeLessThanOrEqual(1);
            run = runs[0];
            if (!run) return false;
            if (isTerminalAutomationRunStateV3(run.state)) return true;
            if (!run.invocationAttentionRequired) return false;
            const reply = await invokeP04Action(context, `${label}-approval`, 'approval.request.list', {
                workflowRunId: run.id, status: 'open',
            });
            expect(reply.ok).toBe(true);
            const approvals = ApprovalQueueListResultV1Schema.parse(reply.data).items;
            expect(approvals.length).toBeLessThanOrEqual(1);
            approvalId = approvals[0]?.artifactId;
            return approvalId !== undefined;
        }, { message: 'The later receipt starts a Run that settles or exposes its open approval', timeout: 180_000 }).toBe(true);
        if (!run) throw new Error('No Run started for the later receipt');
        if (!approvalId) return [run];

        await gotoDomContentLoadedWithRetries(page,
            `${context.uiBaseUrl}/inbox/approvals/${encodeURIComponent(approvalId)}?serverId=${encodeURIComponent(serverId)}`);
        await page.getByTestId('approvals.approve').click();
        await expect.poll(async () => (await readRuns()).map(row => row.state), { timeout: 180_000 }).toEqual(['succeeded']);
        return readRuns();
    }

    test.beforeAll(async () => {
        test.setTimeout(900_000);
        await mkdir(cliHomeDir, { recursive: true });
        await writeFile(resolve(join(cliHomeDir, 'AGENTS.md')), '# UI e2e fixture\n', 'utf8');

        const port = await reserveAvailablePort();
        server = await startServerLight({
            testDir: suiteDir,
            dbProvider: resolveTestDbProvider(process.env, { fallbackProvider: 'sqlite' }),
            port,
            extraEnv: {
                HAPPIER_PUBLIC_SERVER_URL: `http://127.0.0.1:${port}`,
                HAPPIER_BUILD_FEATURES_DENY: 'sharing.contentKeys',
                HAPPIER_FEATURE_AUTH_LOGIN__KEY_CHALLENGE_ENABLED: '1',
            },
        });

        const uiWebEnv = {
            ...process.env,
            EXPO_PUBLIC_DEBUG: '1',
            EXPO_PUBLIC_HAPPY_SERVER_URL: '',
            EXPO_PUBLIC_HAPPY_STORAGE_SCOPE: `e2e-${run.runId}`,
            HAPPIER_E2E_UI_WEB_MODE: 'metro',
            HAPPIER_E2E_UI_WEB_NO_DEV: '0',
            HAPPIER_E2E_UI_WEB_BASE_URL_TIMEOUT_MS: '600000',
            HAPPIER_E2E_UI_WEB_SCRIPT_FETCH_TIMEOUT_MS: '900000',
        };

        test.setTimeout(resolveUiWebBeforeAllTimeoutMs(uiWebEnv));
        ui = await startUiWeb({
            testDir: suiteDir,
            env: {
                ...uiWebEnv,
                EXPO_PUBLIC_HAPPY_SERVER_URL: server.baseUrl,
            },
        });

        uiBaseUrl = normalizeLoopbackBaseUrl(ui.baseUrl);
    });

    test.afterAll(async () => {
        test.setTimeout(120_000);
        for (const caseDaemon of p04Daemons.splice(0).reverse()) await caseDaemon.stop().catch(() => {});
        await daemon?.stop().catch(() => {});
        await ui?.stop().catch(() => {});
        await server?.stop().catch(() => {});
    });

    test('P04.F1 Events detail to saved automation', async ({ page }) => {
        test.setTimeout(900_000);
        const { context, serverId, event, arrive } = await startP04DeploymentEventsCase(page, 'p04-f1');
        const sourceName = event.event.title;
        await gotoDomContentLoadedWithRetries(page, `${context.uiBaseUrl}/workflows`);
        await page.getByRole('tab', { name: 'Events', exact: true }).click();
        await expect(page).toHaveURL(/\/workflows\/events(?:\?|$)/);
        // Opening Events must not treat the reserved route segment as a definition id.
        await expect(page.getByText('Workflow not found', { exact: true })).toHaveCount(0);
        await openP04DeploymentFailure(page, sourceName, arrive);
        await invokeP04MountedCommand(context, 'f1-add-to-workflow', /^Add to a workflow$/);
        await page.getByTestId('automation-plugin-event-cancel').click();
        await expect(page.getByTestId('workflow-event-add-to-workflow')).toBeVisible();
        await page.getByTestId('workflow-event-add-to-cancel').click();

        await invokeP04MountedCommand(context, 'f1-make-workflow', /^Make a workflow from this$/);
        await expect(page.getByTestId('workflow-editor-name')).toHaveValue(sourceName);
        await expect(page.locator('[data-testid^="workflow-editor-sentence-trigger:new:"][data-testid$="-detail"]')).toBeVisible();

        await selectP04DeploymentFailure(page, sourceName, { discardDraft: true });
        await expect(page.getByRole('button', { name: 'Automate this…', exact: true })).toBeVisible();
        await invokeP04MountedCommand(context, 'f1-automate', /^Automate this…$/);
        await expect(page.getByTestId('workflow-builder')).toBeVisible();
        await invokeP04MountedCommand(context, 'f1-continue-in-editor', /^Open.*editor$/i);
        await configureP04DeploymentTrigger(page, context.machineId, 'workflow-editor');
        const workflowName = 'P04 F1 saved from occurrence';
        await page.getByTestId('workflow-editor-name').fill(workflowName);
        await addP04Action(page, 'workflow-editor', 'machines.command.run');
        const command = page.locator('[data-testid^="workflow-editor-action-"][data-testid$="-field-command"]');
        await command.getByRole('button', { name: 'Set Command', exact: true }).click();
        await command.getByRole('textbox').fill('echo P04-F1-effect');
        await page.getByTestId('workflow-editor-save').click();
        const definitions = await invokeP04Action(context, 'f1-saved-definition', 'workflow.definition.list', {});
        expect(definitions.ok).toBe(true);
        const saved = WorkflowDefinitionListResultV1Schema.parse(definitions.data).definitions
            .find(row => row.metadata?.title === workflowName);
        expect(saved).toMatchObject({ contentStatus: 'available', stepCount: 1 });
        if (!saved) throw new Error('Events authoring did not save its ordinary Workflow');
        const links = await invokeP04Action(context, 'f1-saved-trigger', 'workflow.trigger.list', { workflow: saved.definitionId });
        expect(links.ok).toBe(true);
        const savedSets = WorkflowTriggerListResultV1Schema.parse(links.data).sets;
        expect(savedSets).toHaveLength(1);
        expect(savedSets[0].triggers).toHaveLength(1);
        const savedId = savedSets[0].automationId;
        // A later occurrence, rather than Save itself, starts the newly authored automation.
        expect(await readP04Runs(context, 'f1-before-repeat', savedId)).toEqual([]);
        await arrive();
        expect(await waitForP04Run(page, context, serverId, 'f1-arriving-run', savedId)).toMatchObject([{
            state: 'succeeded', sourceArtifactId: saved.definitionId,
            origin: { kind: 'automation', automationId: savedId, cause: {
                kind: 'trigger', triggerKind: 'pluginEvent', triggerId: savedSets[0].triggers[0].id,
                evidence: { eventRef: event.event.identity },
            } },
        }]);
    });

    test('P04.F6 checking refusal cancel and deliberate retry', async ({ page }) => {
        test.setTimeout(900_000);
        const toolsDir = resolve(join(suiteDir, 'p04-f6-tools'));
        const docker = await createOwnServerDockerBoundary(toolsDir);
        const context = await startP04AuthoringCase(page, 'p04-f6-checking', {
            PATH: `${toolsDir}${delimiter}${process.env.PATH ?? ''}`,
        });
        const features = FeaturesResponseSchema.parse(await getJson({ baseUrl: context.serverUrl,
            token: context.token, path: '/v1/features' }));
        const serverId = features.capabilities.serverIdentity.serverIdentityId;
        if (!serverId) throw new Error('Home identity is unavailable');
        let invocationNumber = 0;
        async function invoke(actionId: ActionId, input: unknown) {
            const reply = await invokeP04Action(context, `f6-${++invocationNumber}`, actionId, input);
            if (!reply.ok) throw new Error(`${actionId}: ${JSON.stringify(reply.error)}`);
            return reply.data;
        }
        const source = ProjectSourcesReadOutputV1Schema.parse(await invoke('projects.sources.create', {
            serverId, name: 'Checked deployment', requestKey: randomUUID(),
        }));
        if (!source.ok) throw new Error(source.error);
        const deployment = await prepareAutomationsEverywhereDeployment({ serverId, projectSourceId: source.source.id,
            machine: { homeDir: context.cliHomeDir, target: { machineId: context.machineId } }, docker, invoke });
        const session = await startP04ComposerSession({ page, uiBaseUrl: context.uiBaseUrl, serverId,
            machineId: context.machineId, prompt: 'Ready for the checked deployment journey.' });
        const mcp = await connectStdioMcp({ command: process.execPath,
            args: ['--import', pathToFileURL(resolve(repoRootDir(), 'packages/cli-common/registerSourceRuntime.mjs')).href,
                resolve(repoRootDir(), 'apps/cli/src/index.ts'), 'mcp', 'serve', '--session', session.sessionId],
            env: { ...process.env, CI: '1', HAPPIER_HOME_DIR: context.cliHomeDir, HAPPIER_SERVER_URL: context.serverUrl },
        });
        const seenApprovals = new Set<string>();
        const deploymentUrl = `${context.uiBaseUrl}/deployments/${encodeURIComponent(source.source.id)}`
            + `?serverId=${encodeURIComponent(serverId)}&deploymentEnvironment=${encodeURIComponent(deployment.environmentId)}&happier_hmr=0`;
        const activations = async () => (await docker.readInvocations()).filter(call => call.args[0] === 'compose' && call.args.includes('up'));
        async function readApproval(artifactId: string) {
            const request = ApprovalRequestGetResultV1Schema.parse(await invoke('approval.request.get', { artifactId })).request;
            if (request.v !== 2) throw new Error('Expected the current pending approval');
            return request;
        }
        async function nextPending() {
            let artifactId: string | undefined;
            await expect.poll(async () => {
                const queue = ApprovalQueueListResultV1Schema.parse(await invoke('approval.request.list', {
                    actionId: DEPLOYMENT_DEPLOY_ACTION_ID_V1, status: 'open',
                }));
                artifactId = queue.items.find(item => !seenApprovals.has(item.artifactId))?.artifactId;
                return artifactId !== undefined;
            }, { timeout: 60_000 }).toBe(true);
            if (!artifactId) throw new Error('Deployment did not expose its pending approval');
            seenApprovals.add(artifactId);
            return artifactId;
        }
        let checkNumber = 0;
        async function attachCheck(exitCode: number, onFailure: 'refuse' | 'ask') {
            const currentCheck = ++checkNumber;
            const gateName = `release-check-${currentCheck}`;
            const command = process.platform === 'win32'
                ? `powershell -NoProfile -Command "while (!(Test-Path '${gateName}')) { Start-Sleep -Milliseconds 50 }; [Console]::Error.Write('PRIVATE_CHECK_DIAGNOSTIC'); exit ${exitCode}"`
                : `while [ ! -f '${gateName}' ]; do sleep 0.05; done; printf PRIVATE_CHECK_DIAGNOSTIC >&2; exit ${exitCode}`;
            const checkWorkflow = await createP04Workflow(context, `f6-check-wf-${currentCheck}`, `Deployment check ${currentCheck}`, {
                version: 1, blocks: [{ kind: 'action', id: 'check',
                    actionId: 'machines.command.run', input: { command: { kind: 'literal', value: command } } }],
            });
            const saved = WorkflowTriggerWriteResultV1Schema.parse(await invoke('workflow.trigger.add', {
                actionApproval: 'automatic',
                workflow: checkWorkflow.definitionId, project: { machineId: context.machineId, directory: context.testDir },
                trigger: { kind: 'action', enabled: true, phase: 'before', mode: 'wait', onFailure,
                    actionIds: [DEPLOYMENT_DEPLOY_ACTION_ID_V1] },
            }));
            return { saved, release: () => writeFile(join(context.testDir, gateName), 'release'),
                remove: () => invoke('workflow.trigger.remove', { automationId: saved.set.automationId, triggerId: saved.triggerId }) };
        }
        async function startDeploy() {
            await gotoDomContentLoadedWithRetries(page, deploymentUrl, 180_000);
            await expect(page.getByTestId('project-deployments.environment.deploy')).toBeEnabled({ timeout: 60_000 });
            await page.getByTestId('project-deployments.environment.deploy').click();
            const confirmDeploy = page.getByTestId('actions.confirmation-review.decision-approve');
            await expect(confirmDeploy).toBeVisible({ timeout: 30_000 });
            await confirmDeploy.click();
        }
        const approvalServerId = serverId;
        async function openApproval(artifactId: string) {
            await gotoDomContentLoadedWithRetries(page,
                `${context.uiBaseUrl}/inbox/approvals/${encodeURIComponent(artifactId)}?serverId=${encodeURIComponent(approvalServerId)}&happier_hmr=0`, 180_000);
        }
        let resolveSeed: () => void = () => {};
        let seedReleased = false;
        const releaseSeed = () => {
            if (seedReleased) return;
            seedReleased = true;
            resolveSeed();
        };
        const seedGate = new Promise<void>(resolveGate => { resolveSeed = resolveGate; });
        const seedPattern = `**${AUTOMATION_ACTION_INDEX_HTTP_PATH_V1}`;
        const seedWorkflow = await createP04Workflow(context, 'f6-seed-workflow', 'Seed gate check', {
            version: 1, blocks: [{ kind: 'action', id: 'inspect', actionId: 'actions.policy.get',
                input: { profiles: { kind: 'literal', value: true } } }],
        });
        const seedPage = await page.context().newPage();
        const handleSeedRoute: Parameters<Page['route']>[1] = async route => {
            await seedGate;
            if (seedReleased) {
                await route.fallback().catch(() => {});
                return;
            }
            await route.continue().catch(() => {});
        };
        try {
            const seedWrites: string[] = [];
            seedPage.on('request', request => {
                if (request.method() === 'PUT' && new URL(request.url()).pathname.startsWith('/v1/artifacts/')) {
                    seedWrites.push(request.url());
                }
            });
            await seedPage.route(seedPattern, handleSeedRoute);
            await gotoDomContentLoadedWithRetries(seedPage,
                `${context.uiBaseUrl}/workflows/${encodeURIComponent(seedWorkflow.definitionId)}?serverId=${encodeURIComponent(serverId)}&happier_hmr=0`, 180_000);
            await expect(seedPage.getByTestId('workflow-editor-name')).toHaveValue('Seed gate check', { timeout: 60_000 });
            await seedPage.getByTestId('workflow-editor-name').fill('Seed gate check updated');
            await seedPage.getByTestId('workflow-editor-save').click();
            await expect(seedPage.getByTestId('workflow-editor-save-status-text')).toHaveText('Checking automations…', { timeout: 30_000 });
            await expect(seedPage.getByTestId('workflow-editor-save-cancel')).toBeVisible({ timeout: 30_000 });
            await seedPage.getByTestId('workflow-editor-save-cancel').click();
            await expect(seedPage.getByText('Checking automations…', { exact: true })).toHaveCount(0, { timeout: 30_000 });
            expect(seedWrites).toEqual([]);
            await seedPage.unroute(seedPattern, handleSeedRoute);
            releaseSeed();
            await expect(seedPage.getByTestId('workflow-editor-save')).toBeEnabled({ timeout: 30_000 });
            await seedPage.getByTestId('workflow-editor-save').click();
            await expect.poll(async () => {
                const read = await invokeP04Action(context, `f6-seed-get-${++invocationNumber}`, 'workflow.definition.get', {
                    definitionId: seedWorkflow.definitionId,
                });
                return read.ok ? WorkflowDefinitionGetResultV1Schema.parse(read.data).metadata.title : null;
            }, { timeout: 60_000 }).toBe('Seed gate check updated');
            await seedPage.close();

            // Once selected, cancellation settles the existing durable request too.
            const runningCheck = await attachCheck(7, 'refuse');
            await startDeploy();
            const canceledId = await nextPending();
            await expect(page).toHaveURL(new RegExp(`/inbox/approvals/${encodeURIComponent(canceledId)}(?:\\?|$)`), { timeout: 60_000 });
            await expect(page.getByTestId('approvals.automatic-checks:checking')).toBeVisible({ timeout: 60_000 });
            await expect(page.getByText(/^Checking before /)).toBeVisible({ timeout: 60_000 });
            await page.getByTestId('approvals.cancel').click();
            await expect.poll(async () => (await readApproval(canceledId)).status, { timeout: 60_000 }).toBe('canceled');
            expect(await activations()).toEqual([]);
            await runningCheck.release();
            await runningCheck.remove();

            const failedCheck = await attachCheck(7, 'refuse');
            await startDeploy();
            const refusedId = await nextPending();
            await failedCheck.release();
            await expect.poll(async () => (await readApproval(refusedId)).execution?.errorCode, { timeout: 90_000 }).toBe('action_interception_rejected');
            const refusal = await readApproval(refusedId);
            expect(refusal).toMatchObject({ automaticChecks: { phase: 'refused', runs: [
                { automationId: failedCheck.saved.set.automationId, triggerId: failedCheck.saved.triggerId, runId: expect.any(String) },
            ] }, execution: { ok: false, errorCode: 'action_interception_rejected' } });
            await openApproval(refusedId);
            await expect(page.getByTestId('approvals.automatic-checks:refused')).toBeVisible({ timeout: 60_000 });
            const safeReason = readActionFailurePresentationV1(refusal.execution?.errorCode, refusal.execution?.details);
            expect(safeReason).not.toBeNull();
            await expect(page.getByText(new RegExp(`Deployment check ${checkNumber}`))).toBeVisible({ timeout: 60_000 });
            await expect(page.getByRole('button', { name: 'Open run', exact: true })).toBeVisible({ timeout: 60_000 });
            expect(await page.locator('body').innerText()).not.toContain('PRIVATE_CHECK_DIAGNOSTIC');
            expect(await activations()).toEqual([]);
            const ownerRefusal = await invokeP04Action(context, `f6-owner-refusal-${++invocationNumber}`,
                DEPLOYMENT_DEPLOY_ACTION_ID_V1, { ...deployment, environmentId: randomUUID() });
            expect(ownerRefusal.ok).toBe(false);
            expect(ownerRefusal).not.toMatchObject({ error: { code: 'action_failed' } });
            await failedCheck.remove();

            const overrideCheck = await attachCheck(7, 'ask');
            await startDeploy();
            const overrideId = await nextPending();
            await overrideCheck.release();
            await expect.poll(async () => (await readApproval(overrideId)).automaticChecks?.phase, { timeout: 90_000 }).toBe('override');
            const selfDecision = await mcp.client.callTool({ name: 'action_execute', arguments: {
                actionId: 'approval.request.decide', input: { artifactId: overrideId, decision: 'approve' },
            } });
            expect(parseToolJson(selfDecision)).toMatchObject({ errorCode: 'present_user_required' });
            await openApproval(overrideId);
            await expect(page.getByTestId('approvals.automatic-checks:override')).toBeVisible({ timeout: 60_000 });
            await page.getByTestId('approvals.reject').click();
            await expect.poll(async () => (await readApproval(overrideId)).status, { timeout: 60_000 }).toBe('rejected');
            expect(await activations()).toEqual([]);
            await overrideCheck.remove();

            const passedCheck = await attachCheck(0, 'refuse');
            await startDeploy();
            const passedId = await nextPending();
            await passedCheck.release();
            await expect.poll(async () => (await readApproval(passedId)).execution?.ok, { timeout: 90_000 }).toBe(true);
            await expect.poll(async () => (await activations()).length, { timeout: 60_000 }).toBe(1);
            expect((await readApproval(passedId)).automaticChecks?.phase).toBe('passed');
        } finally {
            await seedPage.unroute(seedPattern, handleSeedRoute).catch(() => {});
            releaseSeed();
            await seedPage.close().catch(() => {});
            await mcp.client.close();
            await mcp.transport.close();
        }
    });

    test('P04.F2 companion Add preserves draft history', async ({ page }) => {
        test.setTimeout(900_000);
        await page.setViewportSize({ width: 1440, height: 900 });
        const { context, event, arrive } = await startP04DeploymentEventsCase(page, 'p04-f2');
        const sourceName = event.event.title;
        const { WorkflowDraftAddressV1Schema, WorkflowDraftGetResultV1Schema, WorkflowDraftMutationResultV1Schema } =
            await import('@happier-dev/protocol/actions/workflowAuthoringAction');
        const definitionId = randomUUID();
        const created = await invokeP04Action(context, 'f2-workflow', 'workflow.definition.create', {
            definitionId, metadata: { title: 'Companion workflow' },
            definition: { version: 1, blocks: [{ kind: 'action', id: 'command', actionId: 'machines.command.run',
                input: { command: { kind: 'literal', value: 'echo companion-event' } } }] },
        });
        expect(created.ok).toBe(true);
        await gotoDomContentLoadedWithRetries(page, `${context.uiBaseUrl}/workflows/${definitionId}`);
        const renamed = `Keep my edit ${run.runId}`;
        const readTriggers = async () => {
            const response = await invokeP04Action(context, 'f2-read-triggers', 'workflow.trigger.list', { workflow: definitionId });
            expect(response.ok).toBe(true);
            return WorkflowTriggerListResultV1Schema.parse(response.data).sets;
        };
        expect(await readTriggers()).toEqual([]);
        await invokeP04MountedCommand(context, 'f2-open-live-events', /^Live events$/);
        const companion = page.getByTestId('workflow-editor-live-events');
        await expect(companion.getByTestId('workflow-editor-live-events:listening:live')).toBeVisible();
        await arrive();
        await companion.getByText(sourceName, { exact: true }).last().click();
        await companion.getByRole('button', { name: 'Only when', exact: true }).click();
        await companion.getByTestId('automation-event-filter-add-clause').click();
        await companion.locator('[data-testid$="-field-picker"]').click();
        await companion.locator('[data-testid$="-field-option-/state"]').click();
        await companion.getByRole('textbox', { name: 'Filter value', exact: true }).fill('"failed"');
        // Ordinary client reverse dispatch reaches the browser's mounted owner;
        // this never installs a test executor or reconstructs an editor address.
        const currentUi = await invokeP04Action(context, 'f2-current-ui', 'ui.current_context.read', {});
        expect(currentUi.ok).toBe(true);
        const reference = CurrentUiContextSnapshotV1Schema.parse(currentUi.data).entity?.reference;
        if (!reference || typeof reference !== 'object' || !('scope' in reference) || !('draftId' in reference)) {
            throw new Error('Expected the mounted Workflow reference');
        }
        const address = WorkflowDraftAddressV1Schema.parse({ scope: reference.scope, draftId: reference.draftId });
        const mounted = async (label: string) => {
            const read = await invokeP04Action(context, label, 'workflow.authoring.draft.get', address);
            expect(read.ok).toBe(true);
            const result = WorkflowDraftGetResultV1Schema.parse(read.data);
            if (result.status !== 'available' || result.drafts.length !== 1) throw new Error('Expected the one mounted Workflow');
            return result.drafts[0]!;
        };
        const initial = await mounted('f2-before-placement');
        const placement = await invokeP04Action(context, 'f2-placement', 'workflow.authoring.draft.edit', {
            ...address, expectedDraftRevision: initial.draftRevision,
            ops: [{ kind: 'rename', name: renamed }],
            settings: { projectTarget: { machineId: context.machineId, directory: context.cliHomeDir } },
        });
        expect(WorkflowDraftMutationResultV1Schema.parse(placement.data)).toMatchObject({ status: 'applied' });
        const beforeAdd = await mounted('f2-before-add');
        await page.getByRole('button', { name: 'Add to this workflow', exact: true }).click();
        const when = page.getByTestId('workflow-editor-when-toggle').filter({ visible: true });
        if (!(await page.getByTestId('workflow-editor-when-body').isVisible())) await when.click();
        const pending = page.locator('[data-testid^="workflow-editor-trigger:new:"]').filter({ has: page.locator('[data-testid$="-starts"]') });
        await expect(pending).toHaveCount(1);
        const staged = await mounted('f2-after-add');
        const filter = staged.incompleteTriggers?.pending[0]?.deploymentEvent?.filter;
        expect(filter).toMatchObject({ all: [{ field: '/state', op: 'eq', value: 'failed' }] });
        expect(await readTriggers()).toEqual([]);
        const stale = await invokeP04Action(context, 'f2-stale-add', 'workflow.authoring.draft.edit', {
            ...address, expectedDraftRevision: beforeAdd.draftRevision,
            settings: { triggers: beforeAdd.settings.triggers },
        });
        expect(stale.ok).toBe(true);
        expect(WorkflowDraftMutationResultV1Schema.parse(stale.data)).toMatchObject({ status: 'refused', reason: 'stale_draft_revision' });
        await expect(pending).toHaveCount(1);
        const beforeSave = await invokeP04Action(context, 'f2-before-save', 'workflow.definition.get', { definitionId });
        expect(WorkflowDefinitionGetResultV1Schema.parse(beforeSave.data).metadata.title).toBe('Companion workflow');
        await page.getByTestId('workflow-editor-undo').click();
        await expect(pending).toHaveCount(0);
        const undone = await mounted('f2-after-undo');
        expect(undone.name).toBe(renamed);
        expect(undone.incompleteTriggers?.pending ?? []).toEqual([]);
        await page.getByTestId('workflow-editor-redo').click();
        await expect(pending).toHaveCount(1);
        await page.getByTestId('workflow-editor-save').click();
        const savedTrigger = page.locator('[data-testid^="workflow-editor-trigger:saved:"][data-testid$="-starts"]');
        await expect(savedTrigger).toHaveCount(1);
        const sets = await readTriggers();
        expect(sets).toHaveLength(1);
        const set = sets[0]!;
        expect(set.triggers).toMatchObject([{ kind: 'pluginEvent', eventRef: event.event.identity }]);
        const detail = await invokeP04Action(context, 'f2-saved-trigger', 'workflow.trigger.list', {
            automationId: set.automationId, triggerId: set.triggers[0]!.id,
        });
        expect(detail.ok).toBe(true);
        expect(WorkflowTriggerListResultV1Schema.parse(detail.data).triggerDefinition?.definition.filter).toEqual(filter);
        const saved = await invokeP04Action(context, 'f2-saved', 'workflow.definition.get', { definitionId });
        expect(WorkflowDefinitionGetResultV1Schema.parse(saved.data).metadata.title).toBe(renamed);
        const readRuns = async () => {
            const response = await invokeP04Action(context, 'f2-runs', 'workflow.run.list', { automationId: set.automationId });
            expect(response.ok).toBe(true);
            return WorkflowRunListResultV1Schema.parse(response.data).runs;
        };
        expect(await readRuns()).toEqual([]);
        await arrive();
        // F2 ends when the daemon starts the saved Workflow. A queued row has not reached the daemon.
        await expect.poll(async () => (await readRuns()).map(row => ({
            started: row.state === 'running' || row.state === 'succeeded',
            machineId: row.machineId,
            origin: row.origin.kind,
        })), { timeout: 180_000 }).toEqual([
            { started: true, machineId: context.machineId, origin: 'automation' },
        ]);
    });

    test('P04.F3 sentence verbs create ordinary Workflows', async ({ page }) => {
        // Four sequential browser Saves and daemon effects use the long UI journey budget.
        test.setTimeout(20 * 60_000);
        const { context, serverId, event, arrive } = await startP04DeploymentEventsCase(page, 'p04-f3');
        const sourceName = event.event.title;
        const sessionTarget = {
            executionTarget: { serverId, machineId: context.machineId },
            directory: { kind: 'path', path: context.cliHomeDir },
            agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        } as const;
        const spawn = await invokeP04Action(context, 'f3-recipient-session', SESSION_SPAWN_NEW_ACTION_ID_V1, {
            ...sessionTarget,
            terminal: { mode: 'plain' },
        });
        expect(spawn.ok, 'Recipient Session spawn Action succeeded').toBe(true);
        const recipient = SessionSpawnNewActionResultV1Schema.parse(spawn.data);
        expect(recipient.type).toBe('success');
        if (recipient.type !== 'success') throw new Error('Recipient Session did not start');
        const verbs = [
            { name: 'command', actionId: 'machines.command.run', insertField: 'stdin', fields: { command: 'echo sentence-effect', stdin: '' } },
            { name: 'message', actionId: 'session.message.send', insertField: 'message', fields: { sessionId: recipient.sessionId, message: 'Sentence message effect: ' } },
            { name: 'Session', actionId: SESSION_SPAWN_NEW_ACTION_ID_V1, insertField: 'title', fields: {
                ...sessionTarget, title: 'Sentence Session: ' } },
            { name: 'another Action', actionId: 'machines.processes.list', insertField: 'query', fields: {
                serverId, machineId: context.machineId, query: 'Deployment state: ' } },
        ] as const;
        for (const verb of verbs) {
            await gotoDomContentLoadedWithRetries(page, `${context.uiBaseUrl}/workflows/events`);
            await openP04DeploymentFailure(page, sourceName, arrive);
            await page.getByRole('button', { name: 'Automate this…', exact: true }).click();
            await expect(page.getByTestId('workflow-builder')).toBeVisible();
            await configureP04DeploymentTrigger(page, context.machineId, 'workflow-builder');
            const name = `Sentence ${verb.name} ${run.runId}`;
            await page.getByTestId('workflow-builder-name').fill(name);
            await addP04Action(page, 'workflow-builder', verb.actionId);
            for (const [field, value] of Object.entries(verb.fields)) {
                const fieldRow = page.locator(`[data-testid^="workflow-builder-action-"][data-testid$="-field-${field}"]`);
                if (!(await fieldRow.isVisible())) {
                    await page.locator('[data-testid^="workflow-builder-action-"][data-testid$="-more-settings"]').click();
                }
                const setField = page.locator(`[data-testid^="workflow-builder-action-"][data-testid$="-field-${field}-set"]`);
                if (await setField.isVisible()) await setField.click();
                if (field === 'executionTarget') {
                    for (const [key, operand] of Object.entries(sessionTarget.executionTarget)) {
                        await fieldRow.locator(`[data-testid$="-literal:executionTarget.${key}"]`).fill(operand);
                    }
                } else if (value !== '') {
                    await fieldRow.getByRole('textbox').fill(typeof value === 'string' ? value : JSON.stringify(value));
                }
            }
            const fieldSelector = `[data-testid^="workflow-builder-action-"][data-testid$="-field-${verb.insertField}"]`;
            const input = page.locator(fieldSelector);
            const picker = verb.name === 'command' ? 'input-0-value' : 'insert-list';
            const openPicker = verb.name === 'command' ? 'input-0-value-trigger' : 'insert';
            await input.locator(`[data-testid$="-field-${verb.insertField}-${openPicker}"]`).click();
            await page.locator(`[data-testid*="-field-${verb.insertField}-${picker}-option-"]`)
                .and(page.getByRole('button', { name: 'State', exact: true })).click();
            await page.getByTestId('workflow-builder-save').click();
            const listed = await invokeP04Action(context, `f3-list-${verb.name}`, 'workflow.definition.list', {});
            expect(listed.ok).toBe(true);
            const matches = WorkflowDefinitionListResultV1Schema.parse(listed.data).definitions.filter(row => row.metadata?.title === name);
            expect(matches).toHaveLength(1);
            const definitionId = matches[0]!.definitionId;
            const [opened, attached] = await Promise.all([
                invokeP04Action(context, `f3-get-${verb.name}`, 'workflow.definition.get', { definitionId }),
                invokeP04Action(context, `f3-triggers-${verb.name}`, 'workflow.trigger.list', { workflow: definitionId }),
            ]);
            const saved = WorkflowDefinitionGetResultV1Schema.parse(opened.data);
            const expectedInput = Object.fromEntries(Object.entries(verb.fields)
                .filter(([key]) => key !== verb.insertField)
                .map(([key, value]) => [key, { kind: 'literal', value }]));
            expect(saved.definition.blocks).toMatchObject([{ kind: 'action', actionId: verb.actionId, input: expectedInput }]);
            const action = saved.definition.blocks[0];
            expect(action?.kind).toBe('action');
            if (action?.kind !== 'action') throw new Error('The sentence did not save its Action');
            const insertedBinding = action.input[verb.insertField];
            const reference = { kind: 'trigger_event', event: event.event.identity, path: ['state'] };
            expect(insertedBinding).toMatchObject(verb.name === 'command' ? reference : {
                kind: 'text', document: { references: [expect.any(Object)] }, input: [reference],
            });
            const sets = WorkflowTriggerListResultV1Schema.parse(attached.data).sets;
            expect(sets.flatMap(set => set.triggers)).toHaveLength(1);
            const automationId = sets[0]!.automationId;
            const runLabel = `f3-runs-${verb.name}`;
            const [beforeArrival] = await Promise.all([
                readP04Runs(context, `${runLabel}-before-arrival`, automationId),
                gotoDomContentLoadedWithRetries(page, `${context.uiBaseUrl}/workflows/${definitionId}`),
            ]);
            expect(beforeArrival).toEqual([]);
            const reopened = await invokeP04Action(context, `f3-reopened-${verb.name}`, 'workflow.definition.get', { definitionId });
            expect(WorkflowDefinitionGetResultV1Schema.parse(reopened.data).definition).toEqual(saved.definition);
            await arrive();
            const runs = await waitForP04Run(page, context, serverId, runLabel, automationId);
            expect(runs.map(({ state, errorCode }) => ({ state, errorCode: errorCode ?? null })), verb.name)
                .toEqual([{ state: 'succeeded', errorCode: null }]);
        }
    });

    test('P04.F5 resource Link shares once and both ends agree', async ({ page, browser }) => {
        test.setTimeout(900_000);
        const context = await startP04AuthoringCase(page, 'p04-f5-machine');
        const readerPage = await browser.newPage();
        try {
            const reader = await startP04AuthoringCase(readerPage, 'p04-f5-reader');
            const features = FeaturesResponseSchema.parse(await getJson({ baseUrl: context.serverUrl,
                token: context.token, path: '/v1/features' }));
            const serverId = features.capabilities.serverIdentity.serverIdentityId;
            if (!serverId) throw new Error('Home identity is unavailable');
            const teamReply = await invokeP04Action(context, 'f5-team', 'teams.create', {
                v: 1, name: 'Release operators', requestKey: randomUUID(),
            });
            expect(teamReply.ok).toBe(true);
            const team = TeamSummaryV1Schema.parse(teamReply.data);
            expect((await invokeP04Action(context, 'f5-team-reader', 'teams.members.add', {
                v: 1, teamId: team.id, accountId: readAccountIdFromToken(reader.token),
                role: 'member', historyAccess: 'from_membership',
            })).ok).toBe(true);
            expect((await invokeP04Action(context, 'f5-machine-audience', 'machines.access.grant.set', {
                serverId, machineId: context.machineId, principal: { kind: 'team', teamId: team.id }, level: 'view',
            })).ok).toBe(true);
            const workflow = await createP04Workflow(context, 'f5-private-workflow', 'Release Machine check', {
                version: 1, blocks: [{ kind: 'action', id: 'inspect', actionId: 'actions.policy.get',
                    input: { profiles: { kind: 'literal', value: true } } }],
            });
            let reads = 0;
            const readGrants = async () => {
                const result = await invokeP04Action(context, `f5-grants-${++reads}`, 'artifact.access.grants.list', {
                    artifactId: workflow.definitionId,
                });
                expect(result.ok).toBe(true);
                return ArtifactAccessGrantsListResponseV1Schema.parse(result.data).grants;
            };
            const readSets = async () => {
                const result = await invokeP04Action(context, `f5-links-${++reads}`, 'workflow.trigger.list', {
                    workflow: workflow.definitionId,
                });
                expect(result.ok).toBe(true);
                return WorkflowTriggerListResultV1Schema.parse(result.data).sets;
            };
            const writes: string[] = [];
            page.on('request', request => {
                const path = new URL(request.url()).pathname;
                if (request.method() === 'PUT' && path === `/v1/artifacts/${workflow.definitionId}/access/grants`) writes.push(path);
            });
            await gotoDomContentLoadedWithRetries(page,
                `${context.uiBaseUrl}/machines/${encodeURIComponent(context.machineId)}?serverId=${encodeURIComponent(serverId)}&happier_hmr=0`, 180_000);
            await expect(page.getByTestId('subject-triggers-link')).toBeVisible({ timeout: 60_000 });
            const openLink = async () => {
                await page.getByTestId('subject-triggers-link').click();
                await page.getByPlaceholder('Find a workflow').fill(workflow.metadata.title);
                await page.getByText(workflow.metadata.title, { exact: true }).last().click();
                await page.getByTestId('resource-link-when.trigger').click();
                await page.locator('[data-testid^="resource-link-when:action:before:"]').first().click();
                await expect(page.getByTestId('resource-link-share')).toBeVisible({ timeout: 30_000 });
                await expect(page.getByTestId('resource-link-submit')).toBeEnabled({ timeout: 30_000 });
                await expect(page.getByRole('button', { name: 'Share and link', exact: true })).toBeVisible({ timeout: 30_000 });
            };
            await openLink();
            await page.getByTestId('resource-link-cancel').click();
            expect(await readGrants()).toEqual([]);
            expect(await readSets()).toEqual([]);
            expect(writes).toEqual([]);
            await openLink();
            await page.getByTestId('resource-link-submit').click();
            await expect.poll(async () => (await readSets()).length, { timeout: 60_000 }).toBe(1);
            expect((await readGrants()).map(row => ({ principal: row.principal, accessLevel: row.accessLevel })))
                .toEqual([{ principal: { kind: 'team', teamId: team.id }, accessLevel: 'view' }]);
            expect(writes).toHaveLength(1);
            await expect(page.getByText(workflow.metadata.title, { exact: true })).toBeVisible({ timeout: 60_000 });
            await gotoDomContentLoadedWithRetries(readerPage,
                `${reader.uiBaseUrl}/machines/${encodeURIComponent(context.machineId)}?serverId=${encodeURIComponent(serverId)}&happier_hmr=0`, 180_000);
            await expect(readerPage.getByText(workflow.metadata.title, { exact: true })).toBeVisible({ timeout: 60_000 });
            await gotoDomContentLoadedWithRetries(page,
                `${context.uiBaseUrl}/workflows/${encodeURIComponent(workflow.definitionId)}?serverId=${encodeURIComponent(serverId)}&happier_hmr=0`, 180_000);
            await expect(page.getByTestId('workflow-editor-run-now')).toBeVisible({ timeout: 60_000 });
            const howWhereToggle = page.getByTestId('workflow-editor-how-where-toggle');
            if (await howWhereToggle.getAttribute('aria-expanded') !== 'true') await howWhereToggle.click();
            const machineChip = page.getByTestId('agent-input-machine-chip');
            await expect(machineChip).toBeVisible({ timeout: 30_000 });
            await machineChip.click();
            await page.getByTestId(`workflow-editor-machine-option:${context.machineId}`).click();
            await page.getByTestId('workflow-editor-run-now').click();
            await expect(page.getByTestId('workflow-run-inputs-run')).toBeVisible({ timeout: 30_000 });
            await page.getByTestId('workflow-run-inputs-run').click();
            await expect.poll(async () => {
                const result = await invokeP04Action(context, `f5-run-${++reads}`, 'workflow.run.list', {
                    sourceArtifactId: workflow.definitionId,
                    starter: 'current_account',
                });
                expect(result.ok).toBe(true);
                return WorkflowRunListResultV1Schema.parse(result.data).runs.some(row => row.state === 'succeeded');
            }, { timeout: 90_000 }).toBe(true);
        } finally {
            await readerPage.close();
        }
    });

    test('P04.F8 consent revision and actor-private check results', async ({ page, browser }) => {
        test.setTimeout(900_000);
        const author = await startP04AuthoringCase(page, 'p04-f8-author');
        const actorPage = await browser.newPage();
        try {
            const actor = await startP04AuthoringCase(actorPage, 'p04-f8-actor');
            const features = FeaturesResponseSchema.parse(await getJson({ baseUrl: author.serverUrl,
                token: author.token, path: '/v1/features' }));
            const serverId = features.capabilities.serverIdentity.serverIdentityId;
            if (!serverId) throw new Error('Home identity is unavailable');
            const actorId = readAccountIdFromToken(actor.token);
            const authorId = readAccountIdFromToken(author.token);
            const teamReply = await invokeP04Action(author, 'f8-team', 'teams.create', {
                v: 1, name: 'Shared check eligibility', requestKey: randomUUID(),
            });
            expect(teamReply.ok, JSON.stringify(teamReply)).toBe(true);
            const team = TeamSummaryV1Schema.parse(teamReply.data);
            expect((await invokeP04Action(author, 'f8-member', 'teams.members.add', {
                v: 1, teamId: team.id, accountId: actorId, role: 'member', historyAccess: 'from_membership',
            })).ok).toBe(true);
            const target = { machineId: actor.machineId, projectDirectory: actor.testDir };
            expect((await invokeP04Action(actor, 'f8-machine-manager', 'machines.access.grant.set', {
                serverId, machineId: actor.machineId, principal: { kind: 'account', accountId: authorId }, level: 'admin',
            })).ok).toBe(true);
            const workflow = await createP04Workflow(author, 'f8-workflow', 'Shared command check', {
                version: 1,
                defaults: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } },
                blocks: [{ kind: 'action', id: 'check', actionId: 'actions.policy.get',
                    input: { profiles: { kind: 'literal', value: true } } },
                { kind: 'step', id: 'review', document: { text: 'Review the command and finish successfully.',
                    references: [], attachments: [] } }],
            });
            expect((await invokeP04Action(author, 'f8-direct-share', 'artifact.access.grants.set', {
                artifactId: workflow.definitionId, principal: { kind: 'account', accountId: actorId }, accessLevel: 'view',
            })).ok).toBe(true);
            const linkReply = await invokeP04Action(author, 'f8-link', 'workflow.trigger.add', {
                workflow: workflow.definitionId, project: { machineId: actor.machineId, directory: actor.testDir },
                trigger: { kind: 'action', phase: 'before', mode: 'wait', onFailure: 'ask', enabled: true,
                    actionIds: ['machines.command.run'], subject: { kind: 'machine', serverId, machineId: actor.machineId } },
            });
            expect(linkReply.ok, JSON.stringify(linkReply)).toBe(true);
            const linked = WorkflowTriggerWriteResultV1Schema.parse(linkReply.data);
            const session = await startP04ComposerSession({ page: actorPage, uiBaseUrl: actor.uiBaseUrl, serverId,
                machineId: actor.machineId, prompt: 'Ready to review the shared command check.' });
            const mcp = await connectStdioMcp({ command: process.execPath,
                args: ['--import', pathToFileURL(resolve(repoRootDir(), 'packages/cli-common/registerSourceRuntime.mjs')).href,
                    resolve(repoRootDir(), 'apps/cli/src/index.ts'), 'mcp', 'serve', '--session', session.sessionId],
                env: { ...process.env, HAPPIER_HOME_DIR: actor.cliHomeDir, HAPPIER_SERVER_URL: actor.serverUrl },
            });
            try {
                let readNumber = 0;
                const readApproval = async (artifactId: string) => {
                    const reply = await invokeP04Action(actor, `f8-read-${++readNumber}`, 'approval.request.get', { artifactId });
                    expect(reply.ok, JSON.stringify(reply)).toBe(true);
                    return ApprovalRequestGetResultV1Schema.parse(reply.data).request;
                };
                const readRuns = async (context: typeof author) => {
                    const reply = await invokeP04Action(context, `f8-runs-${++readNumber}`, 'workflow.run.list', {
                        sourceArtifactId: workflow.definitionId, starter: 'current_account',
                    });
                    expect(reply.ok, JSON.stringify(reply)).toBe(true);
                    return WorkflowRunListResultV1Schema.parse(reply.data).runs;
                };
                const invokeCommand = async (label: string) => {
                    const result = await invokeP04Action(actor, label, 'machines.command.run', { command: 'echo P04-F8-command' }, target, { approve: false });
                    expect(result.ok, JSON.stringify(result)).toBe(true);
                    return ActionApprovalRequestCreatedResultSchema.parse(result.data).artifactId;
                };
                const skippedId = await invokeCommand('f8-skip-command');
                expect(await readApproval(skippedId)).toMatchObject({ automaticChecks: { phase: 'consent' } });
                await gotoDomContentLoadedWithRetries(actorPage,
                    `${actor.uiBaseUrl}/inbox/approvals/${encodeURIComponent(skippedId)}?serverId=${encodeURIComponent(serverId)}&happier_hmr=0`, 180_000);
                await expect(actorPage.getByTestId('approvals.automatic-checks:review')).toBeVisible({ timeout: 60_000 });
                const agentDecision = await mcp.client.callTool({ name: 'action_execute', arguments: {
                    actionId: 'approval.request.decide', input: { artifactId: skippedId, decision: 'approve',
                        triggerConsent: { automationId: linked.set.automationId, triggerId: linked.triggerId, decision: 'allow' } },
                } });
                expect(parseToolJson(agentDecision)).toMatchObject({ errorCode: 'present_user_required' });
                expect(await readApproval(skippedId)).toMatchObject({ status: 'open', automaticChecks: { phase: 'consent', runs: [] } });
                await actorPage.getByTestId('approvals.reject').click();
                await expect(actorPage.getByTestId('approvals.automatic-checks:skipped:0')).toBeVisible({ timeout: 60_000 });
                await expect(actorPage.getByTestId('approvals.automatic-checks:consent')).toHaveCount(0, { timeout: 60_000 });
                await expect(actorPage.getByTestId('approvals.approve')).toBeEnabled({ timeout: 60_000 });
                await actorPage.getByTestId('approvals.approve').click();
                await expect.poll(async () => (await readApproval(skippedId)).status, { timeout: 90_000 }).toBe('executed');
                expect(await readRuns(actor)).toEqual([]);
                const allowedId = await invokeCommand('f8-allow-command');
                await gotoDomContentLoadedWithRetries(actorPage,
                    `${actor.uiBaseUrl}/inbox/approvals/${encodeURIComponent(allowedId)}?serverId=${encodeURIComponent(serverId)}&happier_hmr=0`, 180_000);
                await expect(actorPage.getByTestId('approvals.automatic-checks:review')).toBeVisible({ timeout: 60_000 });
                await actorPage.getByTestId('approvals.automatic-checks:review').click();
                await expect(actorPage.getByTestId('approvals.automatic-checks:review-steps')).toBeVisible({ timeout: 60_000 });
                await expect(actorPage.getByText('Review the command and finish successfully.', { exact: true })).toBeVisible({ timeout: 60_000 });
                await actorPage.getByTestId('approvals.approve').click();
                await expect(actorPage.getByTestId('approvals.automatic-checks:consent')).toHaveCount(0, { timeout: 60_000 });
                await expect(actorPage.getByTestId('approvals.approve')).toBeEnabled({ timeout: 60_000 });
                await actorPage.getByTestId('approvals.approve').click();
                await expect.poll(async () => (await readApproval(allowedId)).status, { timeout: 90_000 }).toBe('executed');
                const completed = await readApproval(allowedId);
                expect(completed).toMatchObject({ automaticChecks: { phase: 'passed', runs: [
                    { automationId: linked.set.automationId, triggerId: linked.triggerId, runId: expect.any(String) },
                ] } });
                await expect.poll(async () => (await readRuns(actor)).some(row => row.state === 'succeeded'), { timeout: 90_000 }).toBe(true);
                expect(await readRuns(author)).toEqual([]);
                const renamed = await invokeP04Action(author, 'f8-rename', 'workflow.definition.edit', {
                    definitionId: workflow.definitionId, expectedRevision: workflow.revision,
                    ops: [{ kind: 'rename', name: 'Renamed command check' }],
                });
                expect(renamed.ok, JSON.stringify(renamed)).toBe(true);
                const renamedDefinition = WorkflowDefinitionEditResultV1Schema.parse(renamed.data);
                const renamedId = await invokeCommand('f8-renamed-command');
                expect(await readApproval(renamedId)).toMatchObject({ automaticChecks: {
                    consents: [expect.objectContaining({ decision: 'allow' })],
                } });
                await gotoDomContentLoadedWithRetries(actorPage,
                    `${actor.uiBaseUrl}/inbox/approvals/${encodeURIComponent(renamedId)}?serverId=${encodeURIComponent(serverId)}&happier_hmr=0`, 180_000);
                await expect(actorPage.getByTestId('approvals.approve')).toBeEnabled({ timeout: 60_000 });
                await expect(actorPage.getByTestId('approvals.automatic-checks:consent')).toHaveCount(0);
                await actorPage.getByTestId('approvals.approve').click();
                await expect.poll(async () => (await readApproval(renamedId)).status, { timeout: 90_000 }).toBe('executed');
                const runsBeforeEdit = (await readRuns(actor)).map(row => row.id);
                const changed = await invokeP04Action(author, 'f8-change-agent-step', 'workflow.definition.edit', {
                    definitionId: workflow.definitionId, expectedRevision: renamedDefinition.revision,
                    ops: [{ kind: 'set_step_prompt', blockId: 'review', text: 'Inspect the command and its working directory carefully.' }],
                });
                expect(changed.ok, JSON.stringify(changed)).toBe(true);
                const changedId = await invokeCommand('f8-changed-command');
                expect(await readApproval(changedId)).toMatchObject({ automaticChecks: { phase: 'consent', runs: [] } });
                expect((await readRuns(actor)).map(row => row.id)).toEqual(runsBeforeEdit);
                await gotoDomContentLoadedWithRetries(actorPage,
                    `${actor.uiBaseUrl}/inbox/approvals/${encodeURIComponent(changedId)}?serverId=${encodeURIComponent(serverId)}&happier_hmr=0`, 180_000);
                // Changed Agent steps open Review steps automatically on re-ask.
                await expect(actorPage.getByTestId('approvals.automatic-checks:review-steps')).toBeVisible({ timeout: 60_000 });
                await expect(actorPage.getByText('Inspect the command and its working directory carefully.', { exact: true })).toBeVisible({ timeout: 60_000 });
                await actorPage.getByTestId('approvals.reject').click();
                await expect(actorPage.getByTestId('approvals.automatic-checks:skipped:0')).toBeVisible({ timeout: 60_000 });
                await expect(actorPage.getByTestId('approvals.automatic-checks:consent')).toHaveCount(0, { timeout: 60_000 });
                await expect(actorPage.getByTestId('approvals.approve')).toBeEnabled({ timeout: 60_000 });
                await actorPage.getByTestId('approvals.approve').click();
                await expect.poll(async () => (await readApproval(changedId)).status, { timeout: 90_000 }).toBe('executed');
                expect((await readRuns(actor)).map(row => row.id)).toEqual(runsBeforeEdit);
                const listed = await invokeP04Action(actor, 'f8-ordinary-automations', 'workflow.trigger.list', { scope: 'account_all' });
                expect(listed.ok).toBe(true);
                // The actor's hidden consent is not an ordinary, independently editable Automation.
                expect(WorkflowTriggerListResultV1Schema.parse(listed.data).sets).toEqual([]);
            } finally {
                await mcp.client.close();
                await mcp.transport.close();
            }
        } finally {
            await actorPage.close();
        }
    });

    test('Canvas reparents a nested step and the saved order reopens in phone List', async ({ page }) => {
        test.setTimeout(900_000);
        const context = await startP04AuthoringCase(page, 'canvas-reparent');
        const title = `Canvas reparent ${run.runId}`;
        const document = (text: string) => ({ text, references: [], attachments: [] });
        const root = {
            kind: 'step' as const, id: 'root-step',
            document: document('Return the root marker.'), input: [], result: { kind: 'text' as const },
        };
        const nested = {
            ...root, id: 'nested-step', name: 'Moved marker', document: document('Return the moved marker.'),
        };
        const wait = {
            kind: 'wait' as const, id: 'group-wait', document: document('Confirm the grouped marker.'),
        };
        const group = { kind: 'group' as const, id: 'group', body: [nested, wait] };
        const finish = { kind: 'finish' as const, id: 'finish', outcome: 'no_work' as const };
        const saved = await createP04Workflow(context, 'canvas-seed', title, {
            version: 1, inputs: [], blocks: [root, group, finish],
            defaults: {
                agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
            },
            finalOutput: { kind: 'result', producer: { blockId: root.id, scope: { kind: 'current' } }, path: [] },
        });
        const editorUrl = `${context.uiBaseUrl}/workflows/${saved.definitionId}`;
        await gotoDomContentLoadedWithRetries(page, editorUrl);
        await page.getByTestId('workflow-editor-view:flow').click();
        const canvas = (id: string) => page.getByTestId(`workflow-editor-flow-${id}`);
        await canvas('zoom-fit').click();
        const moved = canvas('node-nested-step');
        await expect(moved).toHaveAccessibleName(/inside Group/);
        const drag = async (source: string, destination: string) => {
            const from = await canvas(source).boundingBox();
            const to = await canvas(destination).boundingBox();
            if (!from || !to) throw new Error(`The Canvas must show both ${source} and ${destination}`);
            const x = from.x + from.width / 2;
            const y = from.y + from.height / 2;
            const targetX = to.x + to.width / 2;
            const targetY = to.y + to.height / 2;
            await page.mouse.move(x, y);
            await page.mouse.down();
            try {
                await page.mouse.move(x + 16, y + 6, { steps: 4 });
                // The second dragover reaches the registered drop target after the browser starts carrying.
                await page.mouse.move(targetX, targetY, { steps: 12 });
                await page.mouse.move(targetX + 1, targetY + 1);
                await page.mouse.move(targetX, targetY);
            } finally {
                await page.mouse.up();
            }
        };
        await drag('grip-group', 'slot-group-0');
        await expect(moved, 'Dropping Group inside itself preserves the original nesting').toHaveAccessibleName(/inside Group/);
        await drag('grip-nested-step', 'slot-root-2');
        await expect(moved).toHaveAccessibleName(/Moved marker, step 3 of/);
        await expect(moved).not.toHaveAccessibleName(/inside Group/);
        await page.getByTestId('workflow-editor-save').click();

        let readAttempt = 0;
        await expect.poll(async () => {
            const response = await invokeP04Action(context, `canvas-saved-${++readAttempt}`, 'workflow.definition.get',
                { definitionId: saved.definitionId });
            expect(response.ok, 'Read the Workflow definition saved by the editor').toBe(true);
            return WorkflowDefinitionGetResultV1Schema.parse(response.data).definition.blocks;
        }, { timeout: 60_000, message: 'Save commits the new root order and preserves the remaining Group child' }).toMatchObject([
            root, { ...group, body: [wait] }, nested, finish,
        ]);

        await page.setViewportSize({ width: 390, height: 844 });
        await gotoDomContentLoadedWithRetries(page, editorUrl);
        const phoneList = page.getByTestId('workflow-editor-steps-presentation');
        await expect(phoneList, 'Cold phone reopen renders the saved definition in List').toBeVisible({ timeout: 60_000 });
        await expect(phoneList.getByTestId('workflow-editor-step-nested-step-open'))
            .toHaveAccessibleName('Moved marker, step 3 of 4');
        await expect(phoneList.getByTestId('workflow-editor-wait-group-wait-open'))
            .toHaveAccessibleName('Confirm the grouped marker., step 1 of 1');
    });

    test('a disabled Session attention filter keeps both choices after a cold reopen', async ({ page }) => {
        test.setTimeout(900_000);
        const context = await startP04AuthoringCase(page, 'disabled-attention-filter');
        const workflow = await createP04Workflow(context, 'attention-workflow', 'Attention filter roundtrip', {
            version: 1, blocks: [{ kind: 'action', id: 'list', actionId: 'machines.list', input: {} }],
        });
        const placement = await invokeP04Action(context, 'attention-placement', 'workflow.trigger.add', {
            workflow: workflow.definitionId, project: { machineId: context.machineId, directory: context.cliHomeDir },
            trigger: { kind: 'schedule', enabled: false,
                schedule: { kind: 'cron', scheduleExpr: '0 0 1 1 *', everyMs: null, timezone: 'UTC' } },
        });
        expect(placement.ok, JSON.stringify(placement)).toBe(true);
        const { set: { automationId } } = WorkflowTriggerWriteResultV1Schema.parse(placement.data);
        const openEditor = async () => {
            await gotoDomContentLoadedWithRetries(page, `${context.uiBaseUrl}/workflows/${workflow.definitionId}`);
            const listTab = page.getByRole('tab', { name: 'List', exact: true });
            await expect(listTab).toBeVisible();
            if (await listTab.getAttribute('aria-selected') !== 'true') await listTab.click();
            const when = page.getByTestId('workflow-editor-when-toggle').filter({ visible: true });
            if (!(await page.getByTestId('workflow-editor-when-body').isVisible())) await when.click();
        };

        await openEditor();
        await page.getByTestId('workflow-editor-triggers-add').click();
        await page.getByTestId('workflow-editor-triggers-add:session:needsYou').click();
        const pending = page.locator('[data-testid^="workflow-editor-trigger:new:"][data-testid$="-toggle"]');
        const attention = (option: 'decision' | 'blocked' | 'any') => page.getByTestId(`session-lifecycle-attention-kind-${option}`);
        await attention('decision').click();
        await expect(page.getByTestId('automation-event-filter-clause-persisted-0')).toHaveCount(0);
        await expect(pending).toBeChecked();
        await pending.click();
        await expect(pending).not.toBeChecked();
        await page.getByTestId('workflow-editor-save').click();

        let reads = 0;
        const readAttention = async () => {
            const response = await invokeP04Action(context, `attention-read-${++reads}`, 'workflow.trigger.list', { workflow: workflow.definitionId });
            expect(response.ok, JSON.stringify(response)).toBe(true);
            return WorkflowTriggerListResultV1Schema.parse(response.data).sets
                .filter(set => set.automationId === automationId)
                .flatMap(set => set.triggers.filter(trigger => trigger.kind === 'sessionLifecycle')
                    .map(trigger => ({ id: trigger.id, enabled: trigger.enabled, revision: trigger.revision, filter: trigger.filter })));
        };
        await expect.poll(readAttention, { message: 'Save the disabled attention trigger on the original placement', timeout: 60_000 })
            .toMatchObject([{ enabled: false, filter: { v: 1, all: [{ field: '/attentionKind', op: 'eq', value: 'decision' }] } }]);
        const [created] = await readAttention();
        if (!created) throw new Error('The saved attention trigger is missing on the next read');
        await page.setViewportSize({ width: 390, height: 900 });
        await openEditor();
        await expect(attention('decision')).toHaveAttribute('aria-pressed', 'true');
        await expect(attention('blocked')).toHaveAttribute('aria-pressed', 'false');
        await attention('blocked').click();
        await page.getByTestId('workflow-editor-save').click();
        const filter = { v: 1, all: [{ field: '/attentionKind', op: 'in', values: ['decision', 'blocked'] }] };
        await expect.poll(readAttention, { message: 'Save both choices on the same disabled trigger', timeout: 60_000 })
            .toMatchObject([{ id: created.id, enabled: false, filter }]);
        const [saved] = await readAttention();
        if (!saved) throw new Error('The saved attention trigger is missing on the next read');
        expect(saved.revision).toBeGreaterThan(created.revision);
        await openEditor();
        await expect(attention('decision')).toHaveAttribute('aria-pressed', 'true');
        await expect(attention('blocked')).toHaveAttribute('aria-pressed', 'true');
        await expect(attention('any')).toHaveAttribute('aria-pressed', 'false');
        await expect(page.getByTestId(`workflow-editor-trigger:saved:${saved.id}-toggle`)).not.toBeChecked();
        await attention('any').click();
        await page.getByTestId('workflow-editor-save').click();
        await expect.poll(readAttention, { message: 'Save Any on the same disabled attention trigger', timeout: 60_000 })
            .toMatchObject([{ id: saved.id, enabled: false, filter: undefined }]);
        const [updated] = await readAttention();
        if (!updated) throw new Error('The updated attention trigger is missing on the next read');
        expect(updated.revision).toBeGreaterThan(saved.revision);
        await openEditor();
        await expect(attention('any')).toHaveAttribute('aria-pressed', 'true');
        await expect(attention('decision')).toHaveAttribute('aria-pressed', 'false');
        await expect(attention('blocked')).toHaveAttribute('aria-pressed', 'false');
    });

    test('P04.F9 Project defaults share review and member Session profile', async ({ page, browser }) => {
        test.setTimeout(20 * 60_000);
        if (!uiBaseUrl) throw new Error('missing uiBaseUrl fixture');
        await gotoDomContentLoadedWithRetries(page, uiBaseUrl, 300_000);
        const manager = await startP04AuthoringCase(page, 'p04-f9-manager');
        const memberPage = await browser.newPage();
        try {
            const member = await startP04AuthoringCase(memberPage, 'p04-f9-member');
            const features = FeaturesResponseSchema.parse(await getJson({ baseUrl: manager.serverUrl,
                token: manager.token, path: '/v1/features' }));
            const serverId = features.capabilities.serverIdentity.serverIdentityId;
            if (!serverId) throw new Error('Home identity is unavailable');
            const memberPrincipal = { kind: 'account' as const, accountId: readAccountIdFromToken(member.token) };
            const managerPrincipal = { kind: 'account' as const, accountId: readAccountIdFromToken(manager.token) };
            const createdTeam = await invokeP04Action(manager, 'f9-team', 'teams.create', {
                v: 1, initialOwnerAccountId: managerPrincipal.accountId, name: 'Defaults project team', requestKey: randomUUID(),
            });
            expect(createdTeam.ok, JSON.stringify(createdTeam)).toBe(true);
            const team = TeamSummaryV1Schema.parse(createdTeam.data);
            expect((await invokeP04Action(manager, 'f9-team-member', 'teams.members.add', {
                v: 1, teamId: team.id, accountId: memberPrincipal.accountId, role: 'member', historyAccess: 'all_existing',
            })).ok).toBe(true);
            let readNumber = 0;
            const profileName = 'Project command checks';
            await gotoDomContentLoadedWithRetries(page, `${manager.uiBaseUrl}/settings/actions?happier_hmr=0`, 180_000);
            await expect(page.getByTestId('settings-actions:approval-profile-add')).toBeVisible({ timeout: 60_000 });
            await page.getByTestId('settings-actions:approval-profile-add').click();
            await page.getByTestId('settings-actions:approval-profile-add:blank').click();
            await page.getByRole('textbox').last().fill(profileName);
            await page.getByRole('button', { name: 'Create', exact: true }).click();
            await expect(page).toHaveURL(/\/settings\/actions\/profiles\//, { timeout: 60_000 });
            // The existing profile manager creates the identity; the policy owner decodes its readback.
            const profileReply = await invokeP04Action(manager, 'f9-profile', 'actions.policy.get', { profiles: true });
            expect(profileReply.ok, JSON.stringify(profileReply)).toBe(true);
            const profileOutput = ActionPolicyOutputSchemas['actions.policy.get'].parse(profileReply.data);
            if (!('profiles' in profileOutput)) throw new Error('Profile manager did not return its profile collection');
            const profile = profileOutput.profiles.find(row => row.profile.name === profileName);
            if (!profile) throw new Error('The profile created in Settings is missing');
            const sourceName = 'Project with shared approval default';
            const cloneUrl = 'https://github.com/fixture/p04-f9-defaults.git';
            const repository = ProjectSourceRepositorySelectorV1Schema.parse({
                provider: { id: 'happier.scm.forge.github/github', kind: 'github', displayName: 'GitHub', baseUrl: 'https://github.com' },
                repository: { nameWithOwner: 'fixture/p04-f9-defaults', cloneUrl },
                protocol: 'https',
            });
            const sourceReply = await invokeP04Action(manager, 'f9-source', 'projects.sources.create', {
                serverId, name: sourceName, requestKey: randomUUID(), owner: { kind: 'team', teamId: team.id }, repository,
            });
            expect(sourceReply.ok, JSON.stringify(sourceReply)).toBe(true);
            const createdSource = ProjectSourcesReadOutputV1Schema.parse(sourceReply.data);
            if (!createdSource.ok) throw new Error(createdSource.error);
            const sourceRef = { serverId, sourceId: createdSource.source.id };
            const initProjectRepo = async (repoDir: string) => {
                await initGitRepo({ repoDir });
                execGit(repoDir, ['remote', 'add', 'origin', cloneUrl]);
            };
            const managerRepoDir = resolve(join(manager.testDir, 'project-repo'));
            const memberRepoDir = resolve(join(member.testDir, 'project-repo'));
            await Promise.all([initProjectRepo(managerRepoDir), initProjectRepo(memberRepoDir)]);
            const openLocal = await invokeP04Action(manager, 'f9-open-local', 'projects.open', {
                serverId, machineId: manager.machineId, source: { kind: 'folder', path: managerRepoDir }, materialization: { kind: 'attach' },
            });
            expect(openLocal.ok, JSON.stringify(openLocal)).toBe(true);
            const localCheckout = OpenProjectResultV1Schema.parse(openLocal.data);
            if (localCheckout.kind !== 'opened') throw new Error(`Manager local checkout did not open (${localCheckout.kind})`);
            const openLinked = await invokeP04Action(manager, 'f9-open-linked', 'projects.open', {
                serverId, machineId: manager.machineId, materialization: { kind: 'attach' },
                source: { kind: 'source', id: createdSource.source.id, revision: createdSource.source.revision,
                    selector: repository, checkout: localCheckout.workspace },
            });
            expect(openLinked.ok, JSON.stringify(openLinked)).toBe(true);
            const linkedProject = OpenProjectResultV1Schema.parse(openLinked.data);
            if (linkedProject.kind !== 'opened') throw new Error(`Linked project did not open (${linkedProject.kind})`);
            // Both people can reach the check's execution placement; the profile remains private until review.
            expect((await invokeP04Action(member, 'f9-check-machine', 'machines.access.grant.set', {
                serverId, machineId: member.machineId, principal: managerPrincipal, level: 'admin',
            })).ok).toBe(true);
            const workflow = await createP04Workflow(manager, 'f9-check-workflow', 'Project message check', {
                version: 1, blocks: [{ kind: 'action', id: 'check', actionId: 'machines.command.run',
                    input: { command: { kind: 'literal', value: 'echo P04-F9-profile-check' } } }],
            });
            expect((await invokeP04Action(manager, 'f9-share-workflow', 'artifact.access.grants.set', {
                artifactId: workflow.definitionId, principal: memberPrincipal, accessLevel: 'view',
            })).ok).toBe(true);
            const attached = await invokeP04Action(manager, 'f9-profile-check', 'workflow.trigger.add', {
                workflow: workflow.definitionId, project: { machineId: member.machineId, directory: memberRepoDir },
                trigger: { kind: 'action', phase: 'before', mode: 'wait', onFailure: 'refuse', enabled: true,
                    actionIds: ['session.message.send'], subject: { kind: 'approvalProfile', serverId, profileId: profile.id } },
            });
            expect(attached.ok, JSON.stringify(attached)).toBe(true);
            const linked = WorkflowTriggerWriteResultV1Schema.parse(attached.data);
            const readSource = async (actor: typeof manager) => {
                const result = await invokeP04Action(actor, `f9-source-read-${++readNumber}`, 'projects.sources.read', sourceRef);
                expect(result.ok, JSON.stringify(result)).toBe(true);
                const source = ProjectSourcesReadOutputV1Schema.parse(result.data);
                if (!source.ok) throw new Error(source.error);
                return source;
            };
            const readProfileGrants = async () => {
                const result = await invokeP04Action(manager, `f9-profile-grants-${++readNumber}`, 'artifact.access.grants.list', {
                    artifactId: profile.id,
                });
                expect(result.ok, JSON.stringify(result)).toBe(true);
                return ArtifactAccessGrantsListResponseV1Schema.parse(result.data).grants;
            };
            const beforeSource = await readSource(manager);
            const beforeGrants = await readProfileGrants();
            const defaultWrites: string[] = [];
            const grantWrites: string[] = [];
            page.on('request', request => {
                if (request.method() === 'GET') return;
                const path = decodeURIComponent(new URL(request.url()).pathname);
                if (request.method() === 'PUT' && path === `/v1/artifacts/${profile.id}/access/grants`) grantWrites.push(path);
                if (request.method() === 'PATCH' && path === `/v1/projects/sources/${sourceRef.sourceId}`) {
                    const input = ProjectSourcesUpdateInputV1Schema.parse(request.postDataJSON());
                    if (input.patch.sessionDefaults !== undefined) defaultWrites.push(path);
                }
            });
            await gotoDomContentLoadedWithRetries(page,
                `${manager.uiBaseUrl}/projects/${encodeURIComponent(linkedProject.workspace.workspaceId)}/defaults?serverId=${encodeURIComponent(serverId)}&happier_hmr=0`, 180_000);
            const chooseProjectDefault = async () => {
                const scopeTab = page.getByTestId('project-session-defaults-screen.scope:project');
                await expect(scopeTab).toBeVisible({ timeout: 60_000 });
                if (await scopeTab.getAttribute('aria-selected') !== 'true') await scopeTab.click();
                const profileField = page.getByTestId('project-session-defaults-screen.editor-approvalProfile');
                await expect(profileField).toBeVisible({ timeout: 60_000 });
                await profileField.click();
                await page.getByTestId(`project-session-defaults-screen.editor-approvalProfile:${profile.id}`).click();
                await expect(page.getByTestId('project-session-defaults-screen.editor-approvalProfile-share')).toBeVisible({ timeout: 30_000 });
                await expect(page.getByTestId('project-session-defaults-screen.editor-approvalProfile-share.share')).toBeVisible({ timeout: 30_000 });
            };
            await chooseProjectDefault();
            await page.getByTestId('project-session-defaults-screen.editor-approvalProfile-share.dismiss').click();
            expect((await readSource(manager)).sessionDefaults).toEqual(beforeSource.sessionDefaults);
            expect(await readProfileGrants()).toEqual(beforeGrants);
            expect(defaultWrites).toEqual([]);
            expect(grantWrites).toEqual([]);
            await chooseProjectDefault();
            await page.getByTestId('project-session-defaults-screen.editor-approvalProfile-share.share').click();
            await expect.poll(async () => (await readSource(manager)).sessionDefaults?.defaults?.approvalProfileId, { timeout: 60_000 }).toBe(profile.id);
            const savedSource = await readSource(member);
            expect(savedSource.canManage).toBe(false);
            expect(savedSource.sessionDefaults?.defaults).toEqual({ approvalProfileId: profile.id });
            expect((await readProfileGrants()).filter(grant => grant.principal.kind === 'team'
                && grant.principal.teamId === team.id)).toMatchObject([{ accessLevel: 'view' }]);
            expect(defaultWrites).toHaveLength(1);
            expect(grantWrites).toHaveLength(1);
            const memberDefaults = await invokeP04Action(member, 'f9-member-default-context',
                PROJECT_SESSION_DEFAULTS_GET_ACTION_ID_V1, { sourceRef });
            expect(memberDefaults.ok, JSON.stringify(memberDefaults)).toBe(true);
            const defaultContext = ProjectSessionDefaultsGetOutputV1Schema.parse(memberDefaults.data);
            expect(defaultContext.sourceDefaultsRow?.defaults).toEqual({ approvalProfileId: profile.id });
            expect(defaultContext.personalDefaultsRow?.defaults?.approvalProfileId).toBeUndefined();
            const memberWrite = await invokeP04Action(member, 'f9-member-cannot-default', 'projects.sources.update', {
                ...sourceRef, expectedRevision: savedSource.source.revision,
                patch: { sessionDefaults: { expectedRevision: savedSource.sessionDefaults!.revision, defaults: null } },
            });
            expect(memberWrite.ok, JSON.stringify(memberWrite)).toBe(false);
            expect(memberWrite.error, JSON.stringify(memberWrite)).toMatchObject({
                code: 'source_access_denied',
                effectAttempted: false,
            });
            const memberAccessKey = await readCliAccessKey(member.cliHomeDir);
            if (!memberAccessKey) throw new Error('The paired member CLI has no Account credentials');
            const memberCryptoMaterial = accountScopedCryptoMaterialFromCliAccessKey(memberAccessKey);
            const metadataAccess = { baseUrl: member.serverUrl, token: member.token,
                machineKeys: [memberCryptoMaterial.type === 'legacy' ? memberCryptoMaterial.secret : memberCryptoMaterial.machineKey],
                accountEncryptionMaterials: [memberCryptoMaterial] };
            const spawn = async (explicitAccount?: true) => {
                const response = await invokeP04Action(member, `f9-spawn-${explicitAccount ? 'override' : 'project'}`, 'session.spawn_new', {
                    executionTarget: { serverId, machineId: member.machineId }, directory: { kind: 'path', path: memberRepoDir },
                    agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
                    terminal: { mode: 'plain' }, projectContext: { sourceRef }, ...(explicitAccount ? { approvalProfileId: null } : {}),
                });
                expect(response.ok, JSON.stringify(response)).toBe(true);
                const session = SessionSpawnNewActionResultV1Schema.parse(response.data);
                if (session.type !== 'success') throw new Error('Member Project Session did not start');
                return session.sessionId;
            };
            const sessionId = await spawn();
            expect(await fetchSessionMetadataV2({ ...metadataAccess, sessionId })).toMatchObject({
                approvalProfileId: profile.id, approvalProfileTeamOrGroupDerived: true,
            });
            await gotoDomContentLoadedWithRetries(memberPage, `${member.uiBaseUrl}/session/${sessionId}/info?happier_hmr=0`, 180_000);
            await expect(memberPage.getByText(profileName, { exact: true })).toBeVisible({ timeout: 60_000 });
            const readRuns = async () => {
                const response = await invokeP04Action(member, `f9-runs-${++readNumber}`, 'workflow.run.list', {
                    sourceArtifactId: workflow.definitionId, starter: 'current_account',
                });
                expect(response.ok, JSON.stringify(response)).toBe(true);
                return WorkflowRunListResultV1Schema.parse(response.data).runs;
            };
            expect(await readRuns()).toEqual([]);
            const message = await invokeP04Action(member, 'f9-checked-message', 'session.message.send', {
                sessionId, message: 'Confirm the Project profile check before this message.', reply: 'none',
            }, undefined, { approve: false });
            expect(message.ok, JSON.stringify(message)).toBe(true);
            const pendingApprovalId = ActionApprovalRequestCreatedResultSchema.parse(message.data).artifactId;
            const pendingReply = await invokeP04Action(member, `f9-approval-read-${++readNumber}`, 'approval.request.get', {
                artifactId: pendingApprovalId,
            });
            expect(pendingReply.ok, JSON.stringify(pendingReply)).toBe(true);
            expect(ApprovalRequestGetResultV1Schema.parse(pendingReply.data).request).toMatchObject({
                status: 'open',
                automaticChecks: {
                    phase: 'consent',
                    humanApprovalRequired: false,
                    selected: [expect.objectContaining({
                        automationId: linked.set.automationId,
                        triggerId: linked.triggerId,
                        subjectKind: 'approvalProfile',
                        subjectKey: automationSubjectKeyV1(
                            { kind: 'approvalProfile', serverId, profileId: profile.id },
                            workflow.definitionId,
                        ),
                    })],
                },
            });
            await gotoDomContentLoadedWithRetries(memberPage,
                `${member.uiBaseUrl}/inbox/approvals/${encodeURIComponent(pendingApprovalId)}?serverId=${encodeURIComponent(serverId)}&happier_hmr=0`, 180_000);
            await expect(memberPage.getByTestId('approvals.automatic-checks:consent')).toBeVisible({ timeout: 60_000 });
            await memberPage.getByTestId('approvals.approve').click();
            await expect.poll(async () => {
                const reply = await invokeP04Action(member, `f9-approval-read-${++readNumber}`, 'approval.request.get', {
                    artifactId: pendingApprovalId,
                });
                expect(reply.ok, JSON.stringify(reply)).toBe(true);
                return ApprovalRequestGetResultV1Schema.parse(reply.data).request.status;
            }, { timeout: 90_000 }).toBe('executed');
            await expect.poll(async () => (await readRuns()).map(row => row.state), { timeout: 90_000 }).toEqual(['succeeded']);
            const storedSession = await fetchSessionV2(member.serverUrl, member.token, sessionId);
            expect((await invokeP04Action(member, 'f9-explicit-session-override', 'session.approval_profile.set', {
                sessionId, serverId, expectedMetadataRevision: storedSession.metadataVersion, approvalProfileId: null,
            })).ok).toBe(true);
            expect(await fetchSessionMetadataV2({ ...metadataAccess, sessionId })).toMatchObject({
                approvalProfileId: null, approvalProfileTeamOrGroupDerived: false,
            });
            const explicitSessionId = await spawn(true);
            expect(await fetchSessionMetadataV2({ ...metadataAccess, sessionId: explicitSessionId })).toMatchObject({
                approvalProfileId: null, approvalProfileTeamOrGroupDerived: false,
            });
            // Overrides belong to Sessions; the manager's one shared Source default remains intact.
            expect((await readSource(member)).sessionDefaults).toEqual(savedSource.sessionDefaults);
        } finally {
            await memberPage.close();
        }
    });

    test('authors plural V3 Automations and completes one exact-turn lifecycle journey', async ({ page }) => {
        test.setTimeout(900_000);
        if (!server || !uiBaseUrl) throw new Error('missing server/ui fixtures');
        const serverBaseUrl = server.baseUrl;

        await page.setViewportSize({ width: 1440, height: 900 });
        await gotoDomContentLoadedWithRetries(page, uiBaseUrl);
        await ensureAccountReadyForConnect({ page, timeoutMs: 120_000 });

        const testDir = resolve(join(suiteDir, 't1-automations-authoring'));
        await mkdir(testDir, { recursive: true });

        const exactTurnFixtureDir = resolve(join(suiteDir, 't2-exact-turn'));
        await mkdir(exactTurnFixtureDir, { recursive: true });
        const fakeClaudeLogPath = resolve(join(exactTurnFixtureDir, 'fake-claude.jsonl'));
        const exactTurnHoldReleaseFile = resolve(join(exactTurnFixtureDir, 'release-exact-turn-hold'));

        daemon = await authenticateAndStartDaemon({
            page,
            testDir,
            cliHomeDir,
            serverUrl: serverBaseUrl,
            uiBaseUrl,
            createAccount: false,
            extraEnv: {
                HOME: cliHomeDir,
                // The exact-turn lane holds one real parent turn open through the
                // scenario-owned fake Claude boundary (no agent is mocked inside
                // the app); writing the release file later settles it.
                HAPPIER_CLAUDE_PATH: fakeClaudeFixturePath(),
                HAPPIER_E2E_FAKE_CLAUDE_LOG: fakeClaudeLogPath,
                HAPPIER_E2E_FAKE_CLAUDE_LOG_FULL_STDIN: '1',
                HAPPIER_E2E_FAKE_CLAUDE_SCENARIO: 'daemon-runtime-continuity',
                HAPPIER_E2E_FAKE_CLAUDE_RUNTIME_CONTINUITY_RELEASE_FILE: exactTurnHoldReleaseFile,
            },
        });

        await page.goto(uiBaseUrl, { waitUntil: 'domcontentloaded' });
        const authToken = await readAuthTokenFromBrowserStorage(page);
        const machineId = await readMachineIdFromCliAuthLoginStdout(resolve(join(testDir, 'cli.auth.login.stdout.log')));

        await enableAutomationsInSettings({ page, baseUrl: uiBaseUrl });

        const inlineAutomationName = `Inline automation ${run.runId}`;
        await gotoDomContentLoadedWithRetries(page, `${uiBaseUrl}/new?automation=1&happier_hmr=0`, 180_000);
        await selectMachineForNewSession({ page, uiBaseUrl, machineId });
        await expect(page.getByTestId('new-session-automation-chip')).toHaveCount(1, { timeout: 60_000 });
        await page.getByTestId('new-session-automation-chip').click();
        await expect(page.getByTestId('automation-plural-editor')).toHaveCount(1, { timeout: 60_000 });
        await expect(page.getByRole('switch')).toBeChecked({ timeout: 60_000 });
        await page.getByTestId('automation-name').first().fill(inlineAutomationName);
        const firstTriggerId = await addScheduleTrigger(page);
        const secondTriggerId = await addScheduleTrigger(page);
        expect(secondTriggerId).not.toBe(firstTriggerId);
        await page.getByTestId(`automation-trigger-row-${firstTriggerId}`).click();
        await page.getByTestId('automation-trigger-interval-minutes').fill('7');
        await page.getByTestId('automation-trigger-editor-done').click();
        await page.getByTestId(`automation-trigger-row-${secondTriggerId}`).click();
        await expect(page.getByTestId('automation-trigger-interval-minutes')).toHaveValue('60');
        await page.getByTestId('automation-trigger-editor-done').click();
        await page.getByTestId('new-session-composer-input').fill(`inline automation prompt ${run.runId}`);

        await gotoDomContentLoadedWithRetries(page, `${uiBaseUrl}/new?happier_hmr=0`, 180_000);
        await expect(page.getByTestId('automation-name')).toHaveCount(0, { timeout: 60_000 });
        await expect(page.getByTestId('new-session-automation-chip')).toHaveCount(1, { timeout: 60_000 });
        await expect(page.getByTestId('automation-plural-editor')).toHaveCount(0, { timeout: 60_000 });

        await gotoDomContentLoadedWithRetries(page, `${uiBaseUrl}/new?automation=1&happier_hmr=0`, 180_000);
        await selectMachineForNewSession({ page, uiBaseUrl, machineId });
        await expect(page.getByTestId('new-session-automation-chip')).toHaveCount(1, { timeout: 60_000 });
        await page.getByTestId('new-session-automation-chip').click();
        await expect(page.getByTestId('automation-plural-editor')).toHaveCount(1, { timeout: 60_000 });
        await expect(page.getByRole('switch')).toBeChecked({ timeout: 60_000 });
        await page.getByTestId('automation-name').first().fill(inlineAutomationName);
        await expect(page.getByTestId(`automation-trigger-row-${firstTriggerId}`)).toHaveCount(1);
        await expect(page.getByTestId(`automation-trigger-row-${secondTriggerId}`)).toHaveCount(1);
        await page.getByTestId('new-session-composer-input').fill(`inline automation prompt ${run.runId}`);
        await submitAutomationViaComposer({
            page,
            testId: 'new-session-composer-send',
            expectedPathname: '/automations',
        });
        const inlineAutomationId = await expectPersistedAutomation({
            baseUrl: serverBaseUrl,
            token: authToken,
            name: inlineAutomationName,
            targetType: 'newSession',
            expectedTriggers: [
                { id: firstTriggerId, kind: 'schedule', everyMs: 7 * 60_000 },
                { id: secondTriggerId, kind: 'schedule', everyMs: 60 * 60_000 },
            ],
        });
        const inlineAutomationsBeforeRename = await listPersistedAutomations({
            baseUrl: serverBaseUrl,
            token: authToken,
        });
        const inlineBeforeRename = inlineAutomationsBeforeRename.find(
            (automation) => automation.id === inlineAutomationId,
        );
        if (!inlineBeforeRename) {
            throw new Error('Inline automation disappeared from the definition list after creation');
        }

        const session = await createSessionFromNewSessionComposer({
            page,
            uiBaseUrl,
            machineId,
            prompt: `session for automation ${run.runId}`,
        });
        const { sessionId } = session;

        const existingSessionAutomationName = `Existing automation ${run.runId}`;
        const existingSessionAutomationPrompt = `existing-session automation prompt ${run.runId}`;
        const automationAuthoringUrl = new URL(session.sessionHref);
        automationAuthoringUrl.pathname = `${automationAuthoringUrl.pathname}/automations/new`;
        automationAuthoringUrl.searchParams.set('happier_hmr', '0');
        await gotoDomContentLoadedWithRetries(page, automationAuthoringUrl.toString(), 180_000);
        await expect(getVisibleSessionComposer(page)).toHaveCount(1, { timeout: 60_000 });
        await expect(page.getByTestId('automation-name')).toHaveCount(0, { timeout: 60_000 });
        await page.getByTestId('new-session-automation-chip').click();
        await expect(page.getByTestId('automation-name')).toHaveCount(1, { timeout: 60_000 });
        await page.getByTestId('automation-name').fill(existingSessionAutomationName);
        await getVisibleSessionComposer(page).fill(existingSessionAutomationPrompt);
        await submitAutomationViaComposer({
            page,
            testId: 'session-composer-send',
            expectedPathname: `/session/${sessionId}/automations`,
        });
        const existingAutomationId = await expectPersistedAutomation({
            baseUrl: serverBaseUrl,
            token: authToken,
            name: existingSessionAutomationName,
            targetType: 'existingSession',
        });

        // 10.1.1/10.1.3: a zero-trigger Automation still accepts an
        // authenticated Run Now, and the admitted Run records the immutable
        // manual invocation cause.
        const runNowButton = page.getByRole('button', { name: `Run now: ${existingSessionAutomationName}` });
        await expect(runNowButton).toHaveCount(1, { timeout: 60_000 });
        const [runNowResponse] = await Promise.all([
            page.waitForResponse((candidate) => {
                try {
                    return candidate.request().method() === 'POST'
                        && new URL(candidate.url()).pathname === `/v3/automations/${existingAutomationId}/run-now`;
                } catch {
                    return false;
                }
            }, { timeout: 60_000 }),
            runNowButton.click(),
        ]);
        expect(runNowResponse.ok()).toBe(true);
        const runNowBody = await runNowResponse.json() as { run?: PersistedAutomationRunRow };
        expect(runNowBody.run?.cause.kind).toBe('manual');
        const manualRunId = runNowBody.run?.id ?? null;
        if (manualRunId === null) {
            throw new Error('Run Now did not return the admitted Run identity');
        }
        await expect.poll(async () => (
            (await listPersistedAutomationRuns({
                baseUrl: serverBaseUrl,
                token: authToken,
                automationId: existingAutomationId,
            })).filter((candidate) => candidate.cause.kind === 'manual').length
        ), { timeout: 60_000 }).toBeGreaterThanOrEqual(1);

        // 10.4.4/10.2: the exact-turn Session action captures the exact current
        // parent turn and converges with the Automations editor on the one
        // canonical trigger writer, targeting a Session distinct from the source.
        const sourceSession = await createSessionFromNewSessionComposer({
            page,
            uiBaseUrl,
            machineId,
            prompt: `DAEMON_RUNTIME_CONTINUITY_HOLD_${run.runId}`,
        });
        await waitForFakeClaudeRuntimeContinuityEffect({
            logPath: fakeClaudeLogPath,
            promptMarker: `DAEMON_RUNTIME_CONTINUITY_HOLD_${run.runId}`,
            timeoutMs: 120_000,
        });

        await gotoDomContentLoadedWithRetries(
            page,
            `${uiBaseUrl}/session/${sourceSession.sessionId}?happier_hmr=0`,
            180_000,
        );
        await expect(page.getByTestId('transcript-chat-list')).toHaveCount(1, { timeout: 120_000 });
        await page.getByLabel('Open session actions').click();
        const exactTurnMenuItem = page.getByTestId('dropdown-option-header_automateExactTurnCompletion');
        await expect(exactTurnMenuItem).toHaveCount(1, { timeout: 180_000 });

        // 7.2: a failed automations refresh yields a typed retry state instead of
        // presenting cached destinations as current.
        await page.route('**/v3/automations', (route) => route.abort());
        await exactTurnMenuItem.click();
        await page.waitForURL((url) => url.pathname.endsWith('/automations/when-turn-finishes'), { timeout: 60_000 });
        const exactTurnRouteUrl = new URL(page.url());
        const observedTurnId = exactTurnRouteUrl.searchParams.get('sourceTurnId');
        const observedServerId = exactTurnRouteUrl.searchParams.get('sourceServerId');
        if (!observedTurnId || !observedServerId) {
            throw new Error('Session action did not preserve the exact observed turn identity');
        }
        const refreshFailedCard = page.getByTestId('exact-turn-automation-refresh-failed');
        await expect(refreshFailedCard).toHaveCount(1, { timeout: 60_000 });
        await expect(page.getByTestId('exact-turn-automation-destination')).toHaveCount(0);
        await page.unroute('**/v3/automations');
        await refreshFailedCard.getByTestId('exact-turn-automation-refresh-failed-action').click();
        const exactTurnDestination = page.getByTestId('exact-turn-automation-destination');
        await expect(exactTurnDestination).toHaveCount(1, { timeout: 60_000 });
        // The destination stays one searchable virtualized single-select list.
        await expect(exactTurnDestination.getByRole('listbox')).toHaveCount(1);
        const createNewDestinationOption = page.getByTestId('exact-turn-automation-create-new');
        await expect(createNewDestinationOption).toHaveCount(1);
        await expect(createNewDestinationOption).toHaveAttribute('role', 'option');
        await expect(createNewDestinationOption).toHaveAttribute('aria-selected', 'false');
        const existingDestinationOption = page.getByTestId(`exact-turn-automation-existing-${existingAutomationId}`);
        await expect(existingDestinationOption).toHaveCount(1);
        await existingDestinationOption.click();
        await page.waitForURL((url) => url.pathname.endsWith('/automations/edit'), { timeout: 60_000 });
        await expect(page.getByTestId('automation-plural-editor')).toHaveCount(1, { timeout: 120_000 });
        // The zero-trigger target owns no other rows, so the appended exact-turn
        // prefill is the one independently identified trigger row.
        const prefillRows = page.locator('[data-testid^="automation-trigger-row-"]');
        await expect(prefillRows).toHaveCount(1, { timeout: 60_000 });
        const prefillTriggerId = triggerIdFromRowTestId(await prefillRows.first().getAttribute('data-testid'));
        await expect(page.getByTestId(`automation-trigger-enabled-${prefillTriggerId}`))
            .toHaveAttribute('aria-checked', 'true', { timeout: 60_000 });

        await saveAutomationEditorViaSubmit({ page, automationId: existingAutomationId });

        // 3.5/10.4: the saved trigger names the exact source turn while the
        // Automation target stays the distinct existing Session, and the
        // machine assignment survives the authoring flow.
        let savedLifecycleTriggerId: string | null = null;
        await expect.poll(async () => {
            const found = (await listPersistedAutomations({
                baseUrl: serverBaseUrl,
                token: authToken,
            })).find((automation) => automation.id === existingAutomationId);
            const lifecycle = found?.triggers.find((candidate) => candidate.kind === 'sessionLifecycle') ?? null;
            if (!found || !lifecycle) return null;
            savedLifecycleTriggerId = lifecycle.id;
            return {
                triggerId: lifecycle.id,
                enabled: lifecycle.enabled,
                events: lifecycle.events,
                sourceSessionId: lifecycle.sourceSessionId,
                sourceTurnId: lifecycle.policy.kind === 'currentTurn'
                    ? lifecycle.policy.sourceTurnId
                    : null,
                policy: lifecycle.policy.kind,
                remainingOccurrences: lifecycle.remainingOccurrences,
                status: lifecycle.status?.state ?? null,
                existingSessionId: found.existingSessionId,
                hasEnabledAssignment: found.assignments.some((assignment) => assignment.enabled),
            };
        }, { timeout: 60_000 }).toEqual({
            triggerId: expect.any(String),
            enabled: true,
            events: ['parentTurnCompleted'],
            sourceSessionId: sourceSession.sessionId,
            sourceTurnId: observedTurnId,
            policy: 'currentTurn',
            remainingOccurrences: 1,
            status: 'waiting',
            existingSessionId: sessionId,
            hasEnabledAssignment: true,
        });
        const persistedLifecycleTriggerId = requirePollResult<string>(
            savedLifecycleTriggerId,
            'Exact-turn trigger was not persisted with a durable identity',
        );

        // 10.2.2: settling the held parent turn admits exactly one exact-turn Run
        // whose immutable cause names the exact trigger and source facts.
        await releaseFakeClaudeRuntimeContinuityTurn(exactTurnHoldReleaseFile);
        let lifecycleRun: PersistedAutomationRunRow | null = null;
        await expect.poll(async () => {
            const runs = await listPersistedAutomationRuns({
                baseUrl: serverBaseUrl,
                token: authToken,
                automationId: existingAutomationId,
            });
            lifecycleRun = runs.find((candidate) => (
                candidate.cause.kind === 'trigger'
                && candidate.cause.triggerKind === 'sessionLifecycle'
                && candidate.cause.evidence.event === 'parentTurnCompleted'
                && candidate.cause.evidence?.sourceSessionId === sourceSession.sessionId
                && candidate.cause.evidence?.sourceTurnId === observedTurnId
            )) ?? null;
            return lifecycleRun?.id ?? null;
        }, { timeout: 180_000 }).not.toBeNull();
        const persistedLifecycleRun = requirePollResult<PersistedAutomationRunRow>(
            lifecycleRun,
            'Exact-turn Run was not admitted after the parent turn settled',
        );
        expect(persistedLifecycleRun.triggerId).toBe(persistedLifecycleTriggerId);
        expect(persistedLifecycleRun.triggerRetired).toBe(false);

        // Admission alone is not the composed user outcome. The same loaded
        // daemon must claim the exact-turn Run and deliver its Run-owned input
        // into the selected target Session.
        await expect.poll(async () => {
            const runs = await listPersistedAutomationRuns({
                baseUrl: serverBaseUrl,
                token: authToken,
                automationId: existingAutomationId,
            });
            return runs.find((candidate) => candidate.id === persistedLifecycleRun.id)?.state ?? null;
        }, { timeout: 180_000 }).toBe('succeeded');
        const expectedLifecycleInputId = `automation:run:${persistedLifecycleRun.id}`;
        await expect.poll(async () => {
            const messages = await listSessionMessages({
                baseUrl: serverBaseUrl,
                token: authToken,
                sessionId,
            });
            return messages.messages.some((message) => message.localId === expectedLifecycleInputId);
        }, { timeout: 120_000 }).toBe(true);
        const targetMessages = await listSessionMessages({
            baseUrl: serverBaseUrl,
            token: authToken,
            sessionId,
        });
        const lifecycleInput = targetMessages.messages.find((message) => message.localId === expectedLifecycleInputId);
        expect(lifecycleInput?.content).toEqual(expect.objectContaining({
            t: 'plain',
            v: expect.objectContaining({
                role: 'user',
                content: expect.objectContaining({
                    type: 'text',
                    text: existingSessionAutomationPrompt,
                }),
            }),
        }));
        // The owning trigger's projected status follows its admitted Run.
        await expect.poll(async () => {
            const found = (await listPersistedAutomations({
                baseUrl: serverBaseUrl,
                token: authToken,
            })).find((automation) => automation.id === existingAutomationId);
            const lifecycle = found?.triggers.find((candidate) => candidate.kind === 'sessionLifecycle') ?? null;
            return lifecycle ? { state: lifecycle.status?.state ?? null, runId: lifecycle.status?.runId ?? null } : null;
        }, { timeout: 60_000 }).toEqual({
            state: expect.stringMatching(/^(triggered|running|finished)$/u),
            runId: persistedLifecycleRun.id,
        });

        // 10.1.6: removing the trigger through the loaded editor keeps every
        // historical Run renderable from its immutable cause.
        await gotoDomContentLoadedWithRetries(
            page,
            `${uiBaseUrl}/automations/edit?id=${existingAutomationId}&happier_hmr=0`,
            180_000,
        );
        await expect(page.getByTestId('automation-plural-editor')).toHaveCount(1, { timeout: 120_000 });
        const persistedTriggerRows = page.locator('[data-testid^="automation-trigger-row-"]');
        await expect(persistedTriggerRows).toHaveCount(1, { timeout: 60_000 });
        await persistedTriggerRows.first().click();
        await page.getByTestId('automation-trigger-remove').click();
        await expect(page.getByTestId('web-modal-confirm')).toHaveCount(1, { timeout: 30_000 });
        await page.getByTestId('web-modal-confirm').click();
        await expect(persistedTriggerRows).toHaveCount(0, { timeout: 30_000 });
        await saveAutomationEditorViaSubmit({ page, automationId: existingAutomationId });

        await expect.poll(async () => {
            const found = (await listPersistedAutomations({
                baseUrl: serverBaseUrl,
                token: authToken,
            })).find((automation) => automation.id === existingAutomationId);
            if (!found) return null;
            // The ordinary definition no longer carries a retired-trigger
            // census; per-Run retired truth below stays the history evidence.
            return found.triggers.map((candidate) => candidate.kind);
        }, { timeout: 60_000 }).toEqual([]);
        await expect.poll(async () => (
            (await listPersistedAutomationRuns({
                baseUrl: serverBaseUrl,
                token: authToken,
                automationId: existingAutomationId,
            })).map((candidate) => ({
                id: candidate.id,
                causeKind: candidate.cause.kind,
                triggerId: candidate.triggerId,
                triggerRetired: candidate.triggerRetired,
            }))
        ), { timeout: 60_000 }).toContainEqual({
            id: persistedLifecycleRun.id,
            causeKind: 'trigger',
            triggerId: persistedLifecycleTriggerId,
            triggerRetired: true,
        });
        const runHistoryAfterRemoval = await listPersistedAutomationRuns({
            baseUrl: serverBaseUrl,
            token: authToken,
            automationId: existingAutomationId,
        }).then((runs) => runs.map((candidate) => ({
            id: candidate.id,
            causeKind: candidate.cause.kind,
            triggerId: candidate.triggerId,
            triggerRetired: candidate.triggerRetired,
        })));
        expect(runHistoryAfterRemoval).toContainEqual({
            id: persistedLifecycleRun.id,
            causeKind: 'trigger',
            triggerId: persistedLifecycleTriggerId,
            triggerRetired: true,
        });
        // The manual zero-trigger Run keeps its own cause facts untouched.
        expect(runHistoryAfterRemoval).toContainEqual({
            id: manualRunId,
            causeKind: 'manual',
            triggerId: null,
            triggerRetired: false,
        });

        // The retired row stays presented and the retired trigger's historical
        // Run detail remains renderable from its immutable cause snapshot.
        await gotoDomContentLoadedWithRetries(
            page,
            `${uiBaseUrl}/automations/${existingAutomationId}?happier_hmr=0`,
            180_000,
        );
        await expect(page.getByTestId(`automation-retired-trigger-${persistedLifecycleTriggerId}`))
            .toHaveCount(1, { timeout: 120_000 });
        await gotoDomContentLoadedWithRetries(
            page,
            `${uiBaseUrl}/automations/${existingAutomationId}/runs/${persistedLifecycleRun.id}?happier_hmr=0`,
            180_000,
        );
        await expect(page.getByTestId('automation-run-trigger-retired')).toHaveCount(1, { timeout: 120_000 });

        // 10.1.7: a name-only save plus one independent enablement edit must not
        // rotate the untouched trigger's identity, revision, or runtime state.
        const renamedAutomationName = `Inline automation renamed ${run.runId}`;
        await gotoDomContentLoadedWithRetries(
            page,
            `${uiBaseUrl}/automations/edit?id=${inlineAutomationId}&happier_hmr=0`,
            180_000,
        );
        await expect(page.getByTestId('automation-plural-editor')).toHaveCount(1, { timeout: 120_000 });
        const inlineTriggerRows = page.locator('[data-testid^="automation-trigger-row-"]');
        await expect(inlineTriggerRows).toHaveCount(2, { timeout: 60_000 });
        const firstTriggerSwitch = page.getByTestId(`automation-trigger-enabled-${firstTriggerId}`);
        const secondTriggerSwitch = page.getByTestId(`automation-trigger-enabled-${secondTriggerId}`);
        await expect(firstTriggerSwitch).toHaveAttribute('aria-checked', 'true', { timeout: 60_000 });
        await expect(secondTriggerSwitch).toHaveAttribute('aria-checked', 'true');
        const firstTriggerSwitchName = await firstTriggerSwitch.getAttribute('aria-label');
        const secondTriggerSwitchName = await secondTriggerSwitch.getAttribute('aria-label');
        expect(firstTriggerSwitchName).toBeTruthy();
        expect(secondTriggerSwitchName).toBeTruthy();
        expect(firstTriggerSwitchName).not.toBe(secondTriggerSwitchName);
        // Trigger kind choices stay named, keyboard-focusable buttons.
        await page.getByTestId('automation-trigger-add').click();
        for (const kind of ['schedule', 'pluginEvent', 'sessionLifecycle'] as const) {
            const kindChoice = page.getByTestId(`automation-trigger-kind-${kind}`);
            await expect(kindChoice).toHaveCount(1);
            await expect(kindChoice).toHaveAttribute('role', 'button');
            expect(((await kindChoice.innerText()) || '').trim().length).toBeGreaterThan(0);
        }
        // Leave the kind chooser without appending a row.
        await page.getByTestId(`automation-trigger-row-${firstTriggerId}`).click();
        await page.getByTestId('automation-trigger-editor-done').click();
        await expect(inlineTriggerRows).toHaveCount(2);
        await page.getByTestId(`automation-trigger-enabled-${firstTriggerId}`).click();
        await expect(page.getByTestId(`automation-trigger-enabled-${firstTriggerId}`))
            .toHaveAttribute('aria-checked', 'false', { timeout: 30_000 });
        await expect(page.getByTestId(`automation-trigger-enabled-${secondTriggerId}`))
            .toHaveAttribute('aria-checked', 'true');
        await page.getByTestId('automation-name').first().fill(renamedAutomationName);
        await saveAutomationEditorViaSubmit({ page, automationId: inlineAutomationId });

        await expect.poll(async () => {
            const found = (await listPersistedAutomations({
                baseUrl: serverBaseUrl,
                token: authToken,
            })).find((automation) => automation.id === inlineAutomationId);
            if (!found) return null;
            return {
                name: found.name,
                triggersById: Object.fromEntries(found.triggers.map((candidate) => [candidate.id, {
                    revision: candidate.revision,
                    enabled: candidate.enabled,
                }])),
            };
        }, { timeout: 60_000 }).toEqual({
            name: renamedAutomationName,
            triggersById: {
                [firstTriggerId]: { revision: expect.any(Number), enabled: false },
                [secondTriggerId]: { revision: expect.any(Number), enabled: true },
            },
        });
        const inlineAfterRename = (await listPersistedAutomations({
            baseUrl: serverBaseUrl,
            token: authToken,
        })).find((automation) => automation.id === inlineAutomationId);
        if (!inlineAfterRename) {
            throw new Error('Inline automation disappeared from the definition list after the rename save');
        }
        expect(inlineAfterRename.triggers.find((candidate) => candidate.id === firstTriggerId)?.revision)
            .toBeGreaterThan(inlineBeforeRename.triggers.find((candidate) => candidate.id === firstTriggerId)?.revision ?? -1);
        expect(inlineAfterRename.triggers.find((candidate) => candidate.id === secondTriggerId)?.revision)
            .toBe(inlineBeforeRename.triggers.find((candidate) => candidate.id === secondTriggerId)?.revision);

        // 7.2: a stale observed turn with no current replacement shows typed
        // truth and never offers silent retargeting.
        await gotoDomContentLoadedWithRetries(
            page,
            `${uiBaseUrl}/session/${sourceSession.sessionId}/automations/when-turn-finishes`
                + `?sourceSessionId=${sourceSession.sessionId}&sourceTurnId=${observedTurnId}`
                + `&sourceServerId=${observedServerId}&happier_hmr=0`,
            180_000,
        );
        const staleTurnCard = page.getByTestId('exact-turn-automation-stale');
        await expect(staleTurnCard).toHaveCount(1, { timeout: 120_000 });
        await expect(staleTurnCard).toHaveAttribute('role', 'alert');
        await expect(page.getByTestId('exact-turn-automation-stale-action')).toHaveCount(0);
        await expect(page.getByTestId('exact-turn-automation-destination')).toHaveCount(0);
    });
});
