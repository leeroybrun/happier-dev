// @happier-test-preparation host-native

import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it, onTestFailed, onTestFinished } from 'vitest';
import { installBundledPluginUiDeclarationsForTests, installPersonFirstUseAnswerBoundary, installPersonTransientConfirmationBoundary } from '@happier-tests/ui-action-client';
import { ActionOperationListV1ResponseSchema, type ActionOperationSnapshotV1 } from '@happier-dev/protocol/actions/operations/v1';
import { bindMachineAccessActionHttpRequestV1 } from '@happier-dev/protocol/actions/machineAccessActionFamily';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { SharedSavedSecretMutationOutputV1Schema } from '@happier-dev/protocol/account/settings/savedSecretResourceActionsV1';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { BotTemplateDraftResultV1Schema, BotTemplateInstantiateResultV1Schema, BotTemplateReleaseResultV1Schema } from '@happier-dev/protocol/bots/templates/botTemplateActionSchemasV1';
import { refuseAgentActionWithoutRequesterSignInV1, SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contributionIdentity';
import { LaunchProfileV2Schema, SESSION_PRESET_BODY_VERSION } from '@happier-dev/protocol/profiles/v2/schema';
import { OpenProjectResultV1Schema } from '@happier-dev/protocol/projects/openProjectV1';
import { readReviewStartActionResultV1, readReviewWorkflowStartActionResultV1 } from '@happier-dev/protocol/actions/specs/executionRunCompletion';
import { ExecutionRunGetResponseSchema } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { ReviewCommentListResponseV1Schema } from '@happier-dev/protocol/reviews/comments/actions';
import { reviewReviewerIdForSelectionV1 } from '@happier-dev/protocol/reviews/reviewStart';
import { ReviewNativeNewRoundResultV1Schema } from '@happier-dev/protocol/reviews/reviewRoundActionsV1';
import { SessionSpawnNewActionResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { TeamSummaryV1Schema } from '@happier-dev/protocol/teams/projections';
import { readAccountIdFromToken } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { prepareSavedSecretResourceCreateForOperation } from '../../../../apps/cli/src/settings/secrets/hydrateSavedSecretCatalog';
import { enrollProjectDaemonHome, startProjectDaemonFixture, type ProjectDaemonFixture } from '../../src/testkit/daemon/projectDaemon';
import { createIsolatedFakeClaudeControlShim, fakeClaudeEchoResponseText, readFakeClaudeLogEvents, waitForFakeClaudeUserText } from '../../src/testkit/fakeClaude';
import { CLAUDE_ACCOUNT_SERVICE as SERVICE, connectEncryptedClaudeAccount, readClaudeSignInDeclaration } from '../../src/testkit/encryptedClaudeAccount';
import { fetchJson } from '../../src/testkit/http';
import { joinSessionStart } from '../../src/testkit/joinSessionStart';
import { listPendingQueueV2 } from '../../src/testkit/pendingQueueV2';
import { createRunDirs } from '../../src/testkit/runDir';
import { fetchSessionV2 } from '../../src/testkit/sessions';
import { waitFor } from '../../src/testkit/timing';
import { runCliJson } from '../../src/testkit/uiE2e/cliJson';
import { execGit, initGitRepo } from '../../src/testkit/uiE2e/gitRepoFixtures';
import { buildReviewTriageTransitionRequestV1 } from '@happier-dev/protocol/reviews/comments/triageTransition';
import { WorkflowInvocationListResultV1Schema, WorkflowRunGetResultV1Schema, WorkflowRunStartResultV1Schema, WorkflowRunWaitResultV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { ReviewFindingsApplyResultV1Schema } from '@happier-dev/protocol/reviews/reviewApplyV1';
import { readDaemonDiagnostics } from '../../src/testkit/daemon/daemon';
import { redactHarnessLogText } from '../../src/testkit/process/harnessLogRedaction';

const agentTarget = { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } as const;
/** The variables of the Project folder below. The Agent notes a digest of each. */
const SHOP_NAMES = ['SHOP_TOKEN', 'SHOP_LATER_GONE', 'SHOP_FROM_START', 'SHOP_OWNER_ONLY'] as const;
type Person = Awaited<ReturnType<ProjectDaemonFixture['createAccount']>>;
type Execute = Parameters<Parameters<Person['withPersonActionClient']>[0]>[0];

async function accept(person: Person, actionId: ActionId, input: unknown) {
  const settled = await person.executeAsPerson(actionId, input);
  if (!settled.ok) throw new Error(`${actionId} refused: ${JSON.stringify(settled)}`);
  return settled.result;
}

function accountIdOf(person: Person) {
  const accountId = readAccountIdFromToken(person.credentials.token);
  if (!accountId) throw new Error('Fixture credential omitted its Account');
  return accountId;
}

/** One person's own Project in a folder of the computer: the variables it names, each filled from a secret of theirs unless it has no value. */
async function giveProject(baseUrl: string, person: Person, target: Readonly<{ serverId: string; machineId: string }>, path: string, variables: Readonly<Record<string, string | null>>) {
  const opened = OpenProjectResultV1Schema.parse(await accept(person, 'projects.open', { ...target,
    source: { kind: 'folder', path }, materialization: { kind: 'attach' } }));
  if (opened.kind !== 'opened' || !opened.facts?.projectKey) throw new Error(`Project open: ${opened.kind}`);
  const projectRef = { serverId: opened.workspace.serverId, projectKey: opened.facts.projectKey };
  type Act = (actionId: ActionId, input: unknown) => Promise<unknown>;
  const change = async (actionId: ActionId, input: Readonly<Record<string, unknown>>, act: Act = (id, value) => accept(person, id, value)) => {
    const changed = await act(actionId, { projectRef, expectedRevision: await person.readProjectOrganizationRevision(projectRef), ...input });
    expect(changed, `${actionId}: ${JSON.stringify(changed)}`).toMatchObject({ ok: true });
  };
  const bind = (name: string, reference: Readonly<{ ref: string; revision: number }> | null, act?: Act) =>
    change('projects.organization.update', { environmentBinding: { name, reference } }, act);
  await change('projects.setup.set', { workspace: opened.workspace, intent: { kind: 'personal', setupOverrides: { version: 1,
    environmentVariables: Object.keys(variables).map(name => ({ name, kind: 'secret', required: name !== 'SHOP_LATER_GONE' })) } } });
  for (const [name, value] of Object.entries(variables)) {
    if (value === null) continue;
    const resourceId = randomUUID();
    const secret = SharedSavedSecretMutationOutputV1Schema.parse(await accept(person, 'secrets.shared.create',
      await prepareSavedSecretResourceCreateForOperation({ credentials: person.credentials, accountId: accountIdOf(person), accountMode: 'e2ee',
        resourceId, displayName: name, kind: 'token', value, serverHttpBaseUrl: baseUrl })));
    await bind(name, { ref: formatSharedSavedSecretRefV1(resourceId), revision: secret.revision });
  }
  /** `act` is the App that the person has open: this process holds one App, and opening another replaces its sign-in. */
  return { remove: (name: string, act: Act) => bind(name, null, act) };
}

async function filesContaining(directory: string, values: readonly string[]) {
  const files = (await readdir(directory, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile());
  const found = await Promise.all(files.map(async entry => {
    const path = join(entry.parentPath, entry.name);
    const bytes = await readFile(path).catch(() => Buffer.alloc(0));
    return values.some(value => bytes.includes(value)) ? path : null;
  }));
  return found.filter(path => path !== null);
}

/** The process that runs this Session, and whether that computer has recorded an answer it is working on. */
async function readRunner(homeDir: string, sessionId: string): Promise<{ pid: number; working: boolean } | null> {
  const directory = join(homeDir, 'tmp');
  for (const name of await readdir(directory, { recursive: true })) {
    if (!/daemon-sessions[^/\\]*[/\\][^/\\]+\.json$/u.test(name)) continue;
    const marker = JSON.parse(await readFile(join(directory, name), 'utf8').catch(() => 'null')) as
      { happySessionId?: unknown; pid?: unknown; activeTurnId?: unknown } | null;
    if (marker?.happySessionId === sessionId && typeof marker.pid === 'number' && marker.pid > 1) return { pid: marker.pid, working: Boolean(marker.activeTurnId) };
  }
  return null;
}

/** An encrypted guest with their own AI account, and somebody else's computer they may use fully. */
async function shareComputer(scenario: 'echo-user-text' | 'review-json', workspaceDir?: string,
  guestJourney?: Readonly<{ mode: 'plain' | 'e2ee' }>) {
  onTestFinished(installPersonFirstUseAnswerBoundary());
  onTestFinished(installPersonTransientConfirmationBoundary());
  onTestFinished(installBundledPluginUiDeclarationsForTests([await readClaudeSignInDeclaration()]));
  const testDir = createRunDirs({ runLabel: 'core' }).testDir(`encrypted-guest-${randomUUID()}`);
  const plainGuest = guestJourney?.mode === 'plain';
  const reviewFailurePath = /^\/v1\/reviews(?:\/|$)/u;
  const fixture = await startProjectDaemonFixture({ testDir, dbProvider: 'sqlite',
    ...(guestJourney ? {
      advertiseRequestObservationEndpoint: true,
      requestObservation: {
        captureRequestBody: ({ method, path }) => method === 'POST' && /^\/v1\/sessions\/[^/]+\/machine-secret-grants$/u.test(path),
        captureResponseBody: ({ path }) => /^\/v1\/sessions\/[^/]+\/machine-secret-grants(?:\/lent)?$/u.test(path),
      },
    } : { personActionSurface: 'coreAction', ...(scenario === 'review-json' ? {
      advertiseRequestObservationEndpoint: true,
      requestObservation: { captureResponseBody: ({ path }) => reviewFailurePath.test(path) },
    } : {}) }),
    serverEnv: {
      ...(guestJourney ? { HAPPIER_SERVER_LOG_FORMAT: 'json' } : {}),
      ...(plainGuest ? { HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional',
        HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'plain' } : {}),
    } });
  onTestFinished(() => fixture.stop());
  const accountMode = plainGuest ? { encryptionMode: 'plain' as const } : {};
  const owner = await fixture.createAccount('owner', accountMode);
  const guest = await fixture.createAccount('guest', accountMode);
  await fixture.claimHomeOwner(owner);
  const team = TeamSummaryV1Schema.parse(await accept(owner, 'teams.create', { v: 1, name: 'Shared computer',
    initialOwnerAccountId: accountIdOf(owner), requestKey: randomUUID() }));
  await accept(owner, 'teams.members.add', { v: 1, teamId: team.id, accountId: accountIdOf(guest), role: 'member', historyAccess: 'all_existing' });
  const agent = await createIsolatedFakeClaudeControlShim({ testDir, captureEnvironmentKeys: SHOP_NAMES, logFullStdin: true, scenario, keepLaunchConfigDir: true,
    captureStartupInstructions: true });
  const machine = await fixture.enrollDaemon(owner, { ...(workspaceDir ? { workspaceDir } : {}), env: { HAPPIER_CLAUDE_PATH: agent.executablePath } });
  await accept(owner, 'machines.access.grant.set', { ...machine.target, level: 'view', accessClass: 'full',
    principal: { kind: 'account', accountId: accountIdOf(guest) } });
  await accept(owner, 'machines.access.prepareKeys', machine.target);
  const connectedServices: Awaited<ReturnType<typeof connectEncryptedClaudeAccount>> = plainGuest
    ? { v: 2, bindingsByServiceId: {} }
    : await connectEncryptedClaudeAccount(fixture.server.baseUrl, guest);
  return { fixture, owner, guest, agent, machine, connectedServices, testDir };
}

function guestCalls(execute: Execute, { machine, connectedServices }: Awaited<ReturnType<typeof shareComputer>>) {
  const act = async (actionId: ActionId, input: unknown) => {
    const settled = await execute(actionId, input);
    if (!settled.ok) throw new Error(`${actionId} refused: ${JSON.stringify(settled)}`);
    return settled.result;
  };
  const start = async (input: Readonly<Record<string, unknown>> = {}, recoverUnknown = false) => {
    const submit = async () => await joinSessionStart({ executeAsPerson: execute }, machine.target.serverId, await execute('session.spawn_new', {
      executionTarget: machine.target, directory: { kind: 'path', path: machine.workspaceDir }, agentTarget, permissionMode: 'read-only',
      approvalProfileId: null, connectedServices, terminal: { mode: 'plain' }, ...input }));
    const read = (result: Awaited<ReturnType<typeof submit>>) =>
      result.ok ? SessionSpawnNewActionResultV1Schema.safeParse(result.result).data : undefined;
    let started = await submit();
    let session = read(started);
    if (recoverUnknown && typeof input.creationKey === 'string' && session?.type === 'pending'
      && session.outcome === 'unknown' && session.retryWithSameCreationKey) {
      started = await submit();
      session = read(started);
    }
    if (session?.type !== 'success') throw new Error(`Session start: ${JSON.stringify(started)}`);
    return session.sessionId;
  };
  return { act, start };
}

it.each(['full', 'restricted'] as const)('sends an encrypted guest message from their paired CLI with %s computer access', async accessClass => {
  const shared = await shareComputer('echo-user-text');
  const { fixture, owner, guest, agent, machine, testDir } = shared;
  const cliHomeDir = join(testDir, 'guest-cli');
  const cli = await enrollProjectDaemonHome({
    account: guest, homeDir: cliHomeDir, testDir: join(testDir, 'guest-login'),
    serverUrl: fixture.actionServerApiUrl, serverId: fixture.serverId, sourceOptions: fixture.sourceOptions,
  });
  const sessionId = await guest.withPersonActionClient(execute => guestCalls(execute, shared).start());
  const holdsGuestSignIn = async () => (await readdir(join(machine.homeDir, 'requester-session-credentials'), { recursive: true }).catch(() => []))
    .some(name => name.endsWith(`session-${encodeURIComponent(sessionId)}.json`));
  if (accessClass === 'restricted') {
    await accept(owner, 'machines.access.grant.set', {
      ...machine.target, level: 'view', accessClass, principal: { kind: 'account', accountId: accountIdOf(guest) },
    });
    await waitFor(async () => !(await holdsGuestSignIn()), { context: 'the guest sign-in leaves the restricted computer' });
  }
  const receive = (message: string) => waitForFakeClaudeUserText(agent.logPath, seen => seen.includes(message));
  const appMessage = `guest-app-${randomUUID()}`;
  expect(await guest.withPersonActionClient((_execute, compose) => compose(sessionId, appMessage))).toMatchObject({ type: 'success' });
  await receive(appMessage);

  const send = (message: string, label: string, machineId?: string) => runCliJson({
    testDir, cliHomeDir, serverUrl: fixture.actionServerApiUrl, webappUrl: fixture.server.baseUrl,
    env: { ...process.env, NODE_OPTIONS: fixture.sourceOptions }, label, acceptedExitCodes: [1],
    launchOptions: { preferSourceEntrypoint: true, skipSharedDepsBuild: true },
    args: ['actions', 'invoke', 'session.message.send', '--server-id', cli.serverId,
      ...(machineId ? ['--machine-id', machineId] : []),
      '--input-json', JSON.stringify({ sessionId, message, reply: 'none' }), '--yes', '--json'],
  });
  const unpinned = `guest-cli-${randomUUID()}`;
  expect(await send(unpinned, 'unpinned-send')).toMatchObject({ ok: true });
  await receive(unpinned);
  const pinned = `guest-cli-${randomUUID()}`;
  const delivered = await send(pinned, 'pinned-send', machine.target.machineId);
  if (!delivered.ok) {
    const error = delivered.error as { code?: string; failureCause?: { phase?: string; nativeErrorReason?: string } } | undefined;
    throw new Error(`Pinned send refused (${accessClass}): ${JSON.stringify({ code: error?.code, phase: error?.failureCause?.phase,
      reason: error?.failureCause?.nativeErrorReason })}`);
  }
  await receive(pinned);
  const wrongPin = `guest-cli-${randomUUID()}`;
  expect(await send(wrongPin, 'wrong-pin', cli.machineId)).toMatchObject({ ok: false, error: { code: 'target_unavailable' } });
  expect(JSON.stringify(await readFakeClaudeLogEvents(agent.logPath)).includes(wrongPin)).toBe(false);
  if (accessClass === 'restricted') expect(await holdsGuestSignIn()).toBe(false);
});

it("lets an encrypted guest hand work to a background Agent in their own Session on somebody else's computer, also after a restart", async () => {
  const shared = await shareComputer('echo-user-text');
  const { fixture, owner, guest, agent, machine } = shared;
  const answered = async (text: string) => fakeClaudeEchoResponseText(await waitForFakeClaudeUserText(agent.logPath, seen => seen.includes(text)));

  // Both have a Project for the same folder of that computer, each with secrets of their own.
  const shop = join(machine.workspaceDir, 'shop');
  await mkdir(shop);
  const { baseUrl } = fixture.server;
  const own = { SHOP_TOKEN: `guest-shop-${randomUUID()}`, SHOP_LATER_GONE: `guest-gone-${randomUUID()}` };
  const guestProject = await giveProject(baseUrl, guest, machine.target, shop, { ...own, SHOP_FROM_START: null });
  await giveProject(baseUrl, owner, machine.target, shop, { SHOP_TOKEN: `owner-shop-${randomUUID()}`, SHOP_OWNER_ONLY: `owner-only-${randomUUID()}` });

  await guest.withPersonActionClient(async (execute, compose, openSession) => {
    const { act, start } = guestCalls(execute, shared);
    const say = async (sessionId: string, text: string) => {
      await act('session.message.send', { sessionId, message: text, reply: 'none' });
      const answer = await answered(text);
      await waitFor(async () => JSON.stringify(await act('session.transcript.get', { sessionId })).includes(answer),
        { timeoutMs: 60_000, context: `the answer to ${text}` });
    };
    // What "Delegate" on the Session's Agents page sends.
    const delegate = async (sessionId: string) => {
      const task = `guest-task-${randomUUID()}`;
      const started = await act('subagents.delegate.start', { sessionId, backendTargetKeys: ['agent:claude'], instructions: task });
      await answered(task).catch(async cause => {
        // Say what the start and the Run themselves reported.
        throw new Error(`The background Agent never got the task: ${JSON.stringify({ started,
          runs: await execute('execution.run.list', { sessionId }) })}`, { cause });
      });
    };

    // What the Agent that answers in a Session was started with.
    const expectAgentHas = async (sessionId: string, values: Readonly<Partial<Record<typeof SHOP_NAMES[number], string>>>) => {
      const text = `guest-shop-${randomUUID()}`;
      await say(sessionId, text);
      const events = await readFakeClaudeLogEvents(agent.logPath);
      const received = events.find(event => event.type === 'sdk_stdin' && JSON.stringify(event).includes(text));
      const launch = events.find(event => event.type === 'invocation' && event.invocationId === received?.invocationId);
      expect(launch?.environmentAttestation).toEqual(Object.fromEntries(SHOP_NAMES.map(name => {
        const value = values[name];
        return [name, value === undefined ? { present: false }
          : { present: true, byteLength: Buffer.byteLength(value), sha256: createHash('sha256').update(value).digest('hex') }];
      })));
    };
    const inShop = await start({ directory: { kind: 'path', path: shop }, environmentVariables: { SHOP_FROM_START: 'typed-for-this-start' } });
    await expectAgentHas(inShop, { ...own, SHOP_FROM_START: 'typed-for-this-start' });
    // An Agent that repeats a secret of the Project doesn't put it into the conversation.
    await act('session.message.send', { sessionId: inShop, message: 'say environment SHOP_TOKEN', reply: 'none' });
    let conversation = '';
    await waitFor(async () => (conversation = JSON.stringify(await act('session.transcript.get', { sessionId: inShop }))).includes('said '),
      { timeoutMs: 90_000, intervalMs: 1_000, context: 'the answer about SHOP_TOKEN' });
    expect(conversation).toContain('said [redacted]');
    expect(conversation).not.toContain(own.SHOP_TOKEN);
    await guestProject.remove('SHOP_LATER_GONE', act);

    const sessionId = await start();
    await say(sessionId, `guest-first-${randomUUID()}`);
    await delegate(sessionId);

    await machine.restart();
    await say(sessionId, `guest-later-${randomUUID()}`);
    // The App brought their Project as it is now, so the variable they removed is gone and the others are there.
    await expectAgentHas(inShop, { SHOP_TOKEN: own.SHOP_TOKEN, SHOP_FROM_START: 'typed-for-this-start' });
    // Their message opened the Session again with the account they lent, so its background Agents work again too.
    await delegate(sessionId);

    // A file goes to the Session that runs, and to one that stopped, which Send opens again.
    const page = await openSession(sessionId);
    const sendFile = async () => {
      const text = `guest-file-${randomUUID()}`;
      const [name, content] = [`${text}.txt`, `written by the guest ${text}`];
      const sent = await compose(sessionId, `Read it: ${text}`, { name, bytes: new TextEncoder().encode(content) });
      expect(sent, JSON.stringify(sent)).toMatchObject({ type: 'success' });
      const received = await waitForFakeClaudeUserText(agent.logPath, seen => seen.includes(`Read it: ${text}`));
      // The Agent is told a place, and the file there is the guest's.
      const place = received.match(/[^\s"'`(]*\.txt/u)?.[0];
      if (!place) throw new Error(`The Agent wasn't told where the file is: ${received}`);
      expect(await readFile(resolve(machine.workspaceDir, place), 'utf8')).toBe(content);
      await waitFor(async () => await page.openFile(name) === content, { timeoutMs: 60_000, intervalMs: 1_000, failFast: true, context: `the guest opens ${name}` });
    };
    await sendFile();
    await act('session.stop', { sessionId });
    await waitFor(async () => !(await fetchSessionV2(fixture.server.baseUrl, guest.auth.token, sessionId)).active,
      { timeoutMs: 90_000, intervalMs: 1_000, context: 'the Session stopped' });
    // As the page does on Send: a stopped Session opens before it takes the file.
    await act('session.open', { sessionId, intent: 'resume' });
    await sendFile();
    page.close();

    // Their sign-in is kept for this Session only, and no log or Agent received it. No Account key ever reached the computer.
    const kept = await filesContaining(machine.homeDir, [guest.credentials.token]);
    expect(kept.filter(path => path.endsWith('.log') || path.includes('fake-claude'))).toEqual([]);
    expect(await filesContaining(agent.logPath.slice(0, agent.logPath.lastIndexOf('/')), [guest.credentials.token]).then(paths =>
      paths.filter(path => path === agent.logPath))).toEqual([]);
    const secrets = [guest.auth.accountSigningSeed, deriveAccountContentRootV2(guest.auth.accountSigningSeed)]
      .flatMap(secret => (['base64', 'base64url', 'hex'] as const).map(encoding => Buffer.from(secret).toString(encoding)));
    expect(await filesContaining(machine.homeDir, secrets)).toEqual([]);

    // The Session's process dies in the middle of an answer. Its computer can't write into the sealed Session, but the Home
    // hears from it, as the guest, that the answer was cut off: nobody keeps reading "working".
    // Once a second: the Home counts these reads as the guest's own, together with those of the computer that works for them.
    const answerIs = (status: 'in_progress' | 'failed') => waitFor(async () =>
      (await fetchSessionV2(fixture.server.baseUrl, guest.auth.token, sessionId)).latestTurnStatus === status,
      { timeoutMs: 90_000, intervalMs: 1_000, context: `the answer is ${status}` });
    const cutOff = `guest-cut-off-${randomUUID()}`;
    await act('session.message.send', { sessionId, message: `${cutOff} lsl 400 20 100`, reply: 'none' });
    await answered(cutOff);
    await answerIs('in_progress');
    let runner: Awaited<ReturnType<typeof readRunner>> = null;
    await waitFor(async () => (runner = await readRunner(machine.homeDir, sessionId))?.working === true,
      { timeoutMs: 60_000, context: 'the Agent is answering' });
    process.kill(runner!.pid, 'SIGKILL');
    await answerIs('failed');
  });

  // Access withdrawn: nothing more starts there, on nobody's sign-in.
  await accept(owner, 'machines.access.grant.remove', { ...machine.target, principal: { kind: 'account', accountId: accountIdOf(guest) } });
  await expect(guestCalls(guest.executeAsPerson, shared).start()).rejects.toThrow('Session start');
}, 900_000);

it("answers an encrypted guest after their Session's process ended on somebody else's computer, without the setup steps they skipped", async () => {
  const shared = await shareComputer('echo-user-text');
  const { fixture, guest, agent, machine } = shared;
  const shop = join(machine.workspaceDir, 'with-setup');
  await mkdir(join(shop, '.happier'), { recursive: true });
  const setUp = (command: string) => writeFile(join(shop, '.happier/project.json'), JSON.stringify({ version: 1,
    workspace: { setup: [{ kind: 'command', command }] } }));
  await setUp('printf first > setup-ran.txt');
  await giveProject(fixture.server.baseUrl, guest, machine.target, shop, { SHOP_TOKEN: `guest-shop-${randomUUID()}` });

  await guest.withPersonActionClient(async (execute, _compose, openSession) => {
    const { act, start } = guestCalls(execute, shared);
    const starting = start({ directory: { kind: 'path', path: shop } });
    starting.catch(() => undefined);
    // The page asks about the setup steps, and the guest presses Skip.
    let asked: ActionOperationSnapshotV1 | undefined;
    await waitFor(async () => {
      const { items } = ActionOperationListV1ResponseSchema.parse(await act('action.operations.list', machine.target));
      asked = items.find(item => item.setupReview);
      return asked !== undefined;
    }, { timeoutMs: 90_000, intervalMs: 1_000, failFast: true, context: 'the question about the setup steps' });
    if (asked?.domainRef?.kind !== 'projectCommand' || !asked.setupReview) throw new Error(`Setup question: ${JSON.stringify(asked)}`);
    await act('projects.prepare', { workspace: asked.domainRef.sourceWorkspace, phase: 'setup', heldOperationId: asked.operationId,
      expectedEffectDigest: asked.setupReview.reviewedEffectDigest, skipForInvocation: true });
    const sessionId = await starting;

    const send = async (text: string) => { await act('session.message.send', { sessionId, message: text, reply: 'none' }); };
    const answeredOnce = async (text: string) => {
      const answer = fakeClaudeEchoResponseText(await waitForFakeClaudeUserText(agent.logPath, seen => seen.includes(text)));
      await waitFor(async () => JSON.stringify(await act('session.transcript.get', { sessionId })).includes(answer),
        { timeoutMs: 90_000, intervalMs: 1_000, context: `the answer to ${text}` });
      const received = (await readFakeClaudeLogEvents(agent.logPath)).filter(event => event.type === 'sdk_stdin' && String(event.userText).includes(text));
      expect(received).toHaveLength(1);
      expect((await readdir(shop)).filter(name => name.startsWith('setup-ran'))).toEqual([]);
    };
    const runnerPid = async () => {
      const runner = await readRunner(machine.homeDir, sessionId);
      if (!runner) throw new Error('The Session has no process');
      return runner.pid;
    };
    const say = async (text: string) => { await send(text); await answeredOnce(text); };
    const timesHeard = async (text: string) => (await readFakeClaudeLogEvents(agent.logPath))
      .filter(event => event.type === 'sdk_stdin' && String(event.userText).includes(text)).length;
    const isActive = async () => (await fetchSessionV2(fixture.server.baseUrl, guest.auth.token, sessionId)).active;
    await say(`guest-first-${randomUUID()}`);

    // Its process ends and nobody waits: it stays ended, and the next message opens it.
    process.kill(await runnerPid(), 'SIGKILL');
    await waitFor(async () => !(await isActive()), { timeoutMs: 90_000, intervalMs: 1_000, context: 'the Session ended' });
    await say(`guest-next-${randomUUID()}`);

    // Its process ends before it takes a message: the message opens it by itself.
    const stuck = await runnerPid();
    process.kill(stuck, 'SIGSTOP');
    const waiting = `guest-waiting-${randomUUID()}`;
    await send(waiting);
    process.kill(stuck, 'SIGKILL');
    await answeredOnce(waiting);

    // Its process ends in the middle of an answer. As the computer can't read whether the guest stopped the Session, it starts
    // nothing by itself: the guest reads that the answer was cut off, and goes on with a message.
    const cutOff = `guest-cut-off-${randomUUID()}`;
    await send(`${cutOff} lsl 400 20 100`);
    await waitForFakeClaudeUserText(agent.logPath, seen => seen.includes(cutOff));
    await waitFor(async () => (await fetchSessionV2(fixture.server.baseUrl, guest.auth.token, sessionId)).latestTurnStatus === 'in_progress',
      { timeoutMs: 60_000, intervalMs: 1_000, context: 'the Home knows that the Agent is answering' });
    process.kill(await runnerPid(), 'SIGKILL');
    const page = await openSession(sessionId);
    await waitFor(async () => (await page.status()).latestTurnStatus === 'failed', { timeoutMs: 90_000, intervalMs: 1_000, context: 'the page shows the cut-off answer' });
    expect(await page.status()).toMatchObject({ stop: false });
    page.close();
    expect((await fetchSessionV2(fixture.server.baseUrl, guest.auth.token, sessionId)).lastRuntimeIssue).toMatchObject({ code: 'session_host_lost' });
    await say(`guest-after-cut-off-${randomUUID()}`);
    expect(await timesHeard(cutOff)).toBe(1);

    // Its process ends right after it took a message, before the Home knows that the Agent has it: only the guest can say
    // whether to ask again, and what they wrote after it waits for that choice.
    const taken = `guest-taken-${randomUUID()}`;
    await send(`${taken} lsl 400 20 100`);
    await waitForFakeClaudeUserText(agent.logPath, seen => seen.includes(taken));
    process.kill(await runnerPid(), 'SIGKILL');
    const afterTaken = `guest-after-taken-${randomUUID()}`;
    await send(afterTaken);
    let uncertain: string | undefined;
    await waitFor(async () => {
      const { data } = await listPendingQueueV2({ baseUrl: fixture.server.baseUrl, token: guest.auth.token, sessionId });
      uncertain = data.pending?.find(row => JSON.stringify(row).includes('delivery_outcome_uncertain'))?.localId ?? undefined;
      return uncertain !== undefined;
    }, { timeoutMs: 90_000, intervalMs: 1_000, context: 'the guest is asked about the message its Agent may have' });
    expect([await timesHeard(taken), await timesHeard(afterTaken)]).toEqual([1, 0]);
    await act('session.pending.sendAsNew', { sessionId, localId: uncertain });
    await answeredOnce(afterTaken);
    expect(await timesHeard(taken)).toBe(2);

    // The computer goes down with it, the guest writes meanwhile, and the setup steps are others now.
    const away = `guest-away-${randomUUID()}`;
    await machine.restart(async () => {
      process.kill(await runnerPid(), 'SIGKILL');
      await setUp('printf second > setup-ran-2.txt');
      await send(away);
    });
    await answeredOnce(away);
    // The steps are others now, and nobody could be asked: the Session says that they were left out.
    const later = await openSession(sessionId);
    await waitFor(async () => later.text().includes('You can run them in Scripts.'), { timeoutMs: 60_000, intervalMs: 1_000, context: 'the line about the setup steps left out' });
    later.close();
    await say(`guest-last-${randomUUID()}`);
  });
}, 900_000);

it("lets an encrypted guest go on with a background Agent in a Session from before their access was Restricted for a while", async () => {
  const shared = await shareComputer('echo-user-text');
  const { fixture, owner, guest, agent, machine } = shared;
  const setAccess = (accessClass: 'full' | 'restricted') => accept(owner, 'machines.access.grant.set', { ...machine.target, level: 'view', accessClass,
    principal: { kind: 'account', accountId: accountIdOf(guest) } });
  const keepsSignIn = async (sessionId: string) => (await readdir(join(machine.homeDir, 'requester-session-credentials'), { recursive: true }).catch(() => []))
    .some(name => name.endsWith(`session-${encodeURIComponent(sessionId)}.json`));
  type Calls = Readonly<{ act: ReturnType<typeof guestCalls>['act']; start: ReturnType<typeof guestCalls>['start'];
    say(sessionId: string): Promise<void>; agentDelegates(sessionId: string, task: string): Promise<unknown> }>;
  // The guest opens their App anew each time, because this process holds one App.
  const asGuest = <T>(work: (calls: Calls) => Promise<T>) => guest.withPersonActionClient(async execute => {
    const { act, start } = guestCalls(execute, shared);
    return await work({ act, start,
      // The Agent itself calls Happier's tool, asked by a message of the guest.
      agentDelegates: async (sessionId, task) => {
        const requestId = randomUUID();
        await act('session.message.send', { sessionId, reply: 'none', message: `SESSION_MCP_ACTION_JSON:${JSON.stringify({ requestId,
          actionId: 'subagents.delegate.start', input: { sessionId, backendTargetKeys: ['agent:claude'], instructions: task } })}` });
        let answer: Awaited<ReturnType<typeof readFakeClaudeLogEvents>>[number] | undefined;
        await waitFor(async () => (answer = (await readFakeClaudeLogEvents(agent.logPath))
          .find(event => event.type === 'session_mcp_action_result' && event.requestId === requestId)) !== undefined,
          { timeoutMs: 120_000, intervalMs: 1_000, context: 'the Agent has the answer to its call' });
        return answer?.result;
      },
      say: async sessionId => {
        const text = `guest-says-${randomUUID()}`;
        await act('session.message.send', { sessionId, message: text, reply: 'none' });
        const answer = fakeClaudeEchoResponseText(await waitForFakeClaudeUserText(agent.logPath, seen => seen.includes(text)));
        await waitFor(async () => JSON.stringify(await act('session.transcript.get', { sessionId })).includes(answer),
          { timeoutMs: 90_000, intervalMs: 1_000, context: `the answer to ${text}` });
      } });
  });
  const isActive = async (sessionId: string) => (await fetchSessionV2(fixture.server.baseUrl, guest.auth.token, sessionId)).active;

  const [running, stopped, untouched] = await asGuest(async ({ act, start, say, agentDelegates }) => {
    // An Agent in a Read only Session may not start others.
    const working = { permissionMode: 'yolo' };
    const sessions = [await start(working), await start(working), await start(working)] as const;
    for (const sessionId of sessions) await say(sessionId);
    const delegated = await agentDelegates(sessions[0], `guest-task-${randomUUID()}`);
    expect(delegated, JSON.stringify(delegated)).toMatchObject({ ok: true });
    for (const sessionId of sessions) expect(await keepsSignIn(sessionId)).toBe(true);
    await act('session.stop', { sessionId: sessions[1] });
    await waitFor(async () => !(await isActive(sessions[1])),
      { timeoutMs: 90_000, intervalMs: 1_000, context: 'the Session stopped before the access change' });
    expect(await isActive(sessions[0])).toBe(true);
    return sessions;
  });

  await setAccess('restricted');
  await waitFor(async () => !(await keepsSignIn(running)) && !(await keepsSignIn(stopped)) && !(await keepsSignIn(untouched)),
    { timeoutMs: 90_000, intervalMs: 1_000, context: 'the sign-ins left the computer' });
  await asGuest(async ({ act, say, agentDelegates }) => {
    for (const sessionId of [running, stopped]) {
      await say(sessionId);
      expect(await keepsSignIn(sessionId)).toBe(false);
    }
    expect(await agentDelegates(running, 'Nothing starts.')).toMatchObject(refuseAgentActionWithoutRequesterSignInV1());
    await act('session.stop', { sessionId: stopped });
    await waitFor(async () => !(await isActive(stopped)), { timeoutMs: 90_000, intervalMs: 1_000, context: 'the Session stopped' });
    expect(await isActive(running)).toBe(true);
  });

  await setAccess('full');
  await asGuest(async ({ say, agentDelegates }) => {
    for (const sessionId of [stopped, running]) {
      // The one that still runs without the sign-in ends once nothing is at work in it.
      await waitFor(async () => !(await isActive(sessionId)), { timeoutMs: 90_000, intervalMs: 1_000, context: 'the Session without its sign-in ended' });
      await say(sessionId);
      const task = `guest-task-${randomUUID()}`;
      const started = await agentDelegates(sessionId, task);
      expect(started, JSON.stringify(started)).toMatchObject({ ok: true });
      await waitForFakeClaudeUserText(agent.logPath, seen => seen.includes(task));
      expect(await keepsSignIn(sessionId)).toBe(true);
    }
    // Without a message of the guest nothing comes back.
    expect(await keepsSignIn(untouched)).toBe(false);
  });
}, 900_000);

async function exerciseGuestSecretQuestion(mode: 'plain' | 'e2ee', restoresAccess: boolean, afterFull: 'idle' | 'resume' | 'message' | 'cold' = 'idle') {
  const { ActionApprovalRequestCreatedResultSchema, ActionExecuteResultSchema } = await import('@happier-dev/protocol/actions/actionExecutionResult');
  const { ApprovalRequestGetResultV1Schema } = await import('@happier-dev/protocol/approvals/approvalRequestPublicRead');
  const { SessionMessageSendResultV1Schema } = await import('@happier-dev/protocol/sessions/messages/sessionInputAdmission');
  const { SecretRequestPublicInputV1Schema } = await import('@happier-dev/protocol/actions/actionSpecs');
  const { SECRET_REQUEST_ACTION_ID_V1 } = await import('@happier-dev/protocol/actions/actionIds');
  const { continueConfidentialActionInputs } = await import('../../../../apps/ui/sources/sync/ops/actions/confidentialSecretContinuation');
  const { getActiveServerAccountScope } = await import('../../../../apps/ui/sources/sync/domains/scope/activeServerAccountScope');
  const { readDaemonDiagnostics } = await import('../../src/testkit/daemon/daemon');
  const shared = await shareComputer('echo-user-text', undefined, restoresAccess ? { mode } : undefined);
  const { fixture, owner, guest, agent, machine, testDir } = shared;
  const { baseUrl } = fixture.server;
  let observedSessionId: string | undefined;
  const grantKinds = (grants: unknown) => Array.isArray(grants)
    ? grants.flatMap(grant => {
      const kind: unknown = grant?.subject?.credential?.kind ?? grant?.credential?.kind;
      return typeof kind === 'string' && ['requesterSignIn', 'connectedService', 'savedSecret', 'startProject'].includes(kind) ? [kind] : [];
    }) : [];
  const readJson = (body: { text: string } | null): Record<string, unknown> => {
    try { return JSON.parse(body?.text ?? '{}') ?? {}; } catch { return {}; }
  };
  const observedGrants = (sessionId: string) => {
    const path = `/v1/sessions/${sessionId}/machine-secret-grants`;
    return (fixture.requestProxy?.entries() ?? []).filter(entry => entry.path === path || entry.path === `${path}/lent`)
      .map(entry => {
        const request = readJson(entry.body);
        const response = readJson(entry.responseBody);
        const lent = response.lent as { subjects?: unknown } | undefined;
        return { method: entry.method, operation: request.operation === 'set' || request.operation === 'read' ? request.operation : undefined,
          status: entry.statusCode, startedAtMs: entry.startedAtMs, endedAtMs: entry.endedAtMs,
          sent: grantKinds(request.grants), returned: grantKinds(response.grants ?? lent?.subjects),
          phase: typeof response.authorizationRefusal === 'string' && /^[a-z_]+$/u.test(response.authorizationRefusal)
            ? response.authorizationRefusal : undefined };
      });
  };
  const observations: unknown[] = [];
  const observePending = async (stage: string) => {
    if (!observedSessionId) return;
    const detail = await fetchSessionV2(baseUrl, guest.auth.token, observedSessionId).catch(() => null);
    const pending = await listPendingQueueV2({ baseUrl, token: guest.auth.token, sessionId: observedSessionId }).catch(() => null);
    observations.push({ stage, at: Date.now(), active: detail?.active, runtimeActivityState: detail?.runtimeActivityState,
      activation: detail?.pendingActivationAuthorization, failure: detail?.pendingActivationFailureDetails,
      pending: pending?.data.pending?.map(row => ({ localId: row.localId, status: row.status,
        requestedAction: 'requestedAction' in row ? row.requestedAction : undefined,
        deliveryState: 'deliveryState' in row ? row.deliveryState : undefined,
        deliveryBlockedReason: 'deliveryBlockedReason' in row ? row.deliveryBlockedReason : undefined })) });
  };
  const setAccess = async (accessClass: 'full' | 'restricted') => {
    // The guest keeps their App connected. The owner changes the grant from their own sign-in.
    const grant = bindMachineAccessActionHttpRequestV1('machines.access.grant.set', {
      ...machine.target, level: 'view', accessClass, principal: { kind: 'account', accountId: accountIdOf(guest) },
    });
    expect(await fetchJson(new URL(grant.path, baseUrl).href, { method: grant.method,
      headers: { Authorization: `Bearer ${owner.auth.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(grant.body) })).toMatchObject({ status: 200 });
  };
  let completeWaiting: ((execute: Execute) => Promise<void>) | undefined;
  await guest.withPersonActionClient(async (execute, _compose, openSession) => {
    const { start, act } = guestCalls(execute, shared);
    const sessionId = await start({ permissionMode: restoresAccess ? 'default' : 'yolo' });
    observedSessionId = sessionId;
    if (restoresAccess) {
      const send = async (message: string) => SessionMessageSendResultV1Schema.parse(await act('session.message.send', { sessionId, message, reply: 'none' }));
      const answerTo = async (message: string, guestAct = act) => {
        const received = await waitForFakeClaudeUserText(agent.logPath, seen => seen.includes(message), { timeoutMs: 65_000 });
        const reply = fakeClaudeEchoResponseText(received);
        await waitFor(async () => JSON.stringify(await guestAct('session.transcript.get', { sessionId })).includes(reply),
          { timeoutMs: 65_000, context: 'the guest sees the answer' });
      };
      const first = `guest-first-${randomUUID()}`;
      await send(first);
      await answerTo(first);
      const {
        ACCOUNT_SIGN_INS_LIST_HTTP_PATH_V1, AccountSignInsListOutputSchema, OTHER_COMPUTER_SIGN_IN_METHOD_V1,
      } = await import('@happier-dev/protocol/auth/accountSignIns');
      const hasHomeSignIn = async () => {
        const response = await fetchJson(new URL(ACCOUNT_SIGN_INS_LIST_HTTP_PATH_V1, baseUrl).href, {
          method: 'POST', headers: { Authorization: `Bearer ${guest.auth.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        expect(response.status).toBe(200);
        return AccountSignInsListOutputSchema.parse(response.data).signIns.some(signIn =>
          signIn.method === OTHER_COMPUTER_SIGN_IN_METHOD_V1 && signIn.machineId === machine.target.machineId);
      };
      const hasLocalSignIn = async () => (await readdir(join(machine.homeDir, 'requester-session-credentials'), { recursive: true }).catch(() => []))
        .some(name => name.endsWith(`session-${encodeURIComponent(sessionId)}.json`));
      if (mode === 'e2ee') {
        expect(await hasLocalSignIn()).toBe(true);
        expect(await hasHomeSignIn()).toBe(true);
      }
      await setAccess('restricted');
      await waitFor(async () => !(await fetchSessionV2(baseUrl, guest.auth.token, sessionId)).active,
        { timeoutMs: 65_000, context: 'the original runner ends after its last answer' });
      if (mode === 'e2ee') {
        await waitFor(async () => !(await hasLocalSignIn()) && !(await hasHomeSignIn()),
          { timeoutMs: 90_000, context: 'the original guest sign-in is gone from the computer and Home' });
        // Keep the computer offline so the messages are still waiting when Full returns.
        await machine.daemon.stop();
      }

      const waiting = [`guest-next-${randomUUID()}`, `guest-last-${randomUUID()}`];
      const receipts = [await send(waiting[0]!), await send(waiting[1]!)];
      expect(receipts.map(receipt => receipt.status)).toEqual(['accepted', 'accepted']);
      const acceptedIds = receipts.map(receipt => {
        if (receipt.status !== 'accepted') throw new Error('Pending guest Send was refused');
        return receipt.localId;
      });
      const pending = await listPendingQueueV2({ baseUrl, token: guest.auth.token, sessionId });
      expect(pending.data.pending?.map(row => row.localId)).toEqual(acceptedIds);
      const received = async () => (await readFakeClaudeLogEvents(agent.logPath))
        .filter(event => event.type === 'sdk_stdin')
        .flatMap(event => waiting.filter(text => String(event.userText).includes(text)));
      expect(await received()).toEqual([]);
      const renewals = () => observedGrants(sessionId).filter(({ operation, status, sent }) =>
        operation === 'set' && status === 200 && sent.includes('requesterSignIn')).length;
      const renewalsBefore = mode === 'e2ee' ? renewals() : 0;
      if (mode === 'e2ee') await observePending('restricted');
      completeWaiting = async activeExecute => {
        const { act: guestAct } = guestCalls(activeExecute, shared);
        if (mode === 'e2ee') {
          await observePending('restored');
          if (afterFull === 'resume') {
            await guestAct('session.open', { sessionId, intent: 'resume' });
          }
          if (afterFull === 'message') {
            const next = `guest-after-full-${randomUUID()}`;
            waiting.push(next);
            expect(await send(next)).toMatchObject({ status: 'accepted' });
          }
          await waitFor(() => renewals() > renewalsBefore, {
            timeoutMs: 65_000, context: `the guest App renews this Session’s sign-in after Full returns (${afterFull})`,
          });
          await observePending('renewed');
        }
        for (const text of waiting) await answerTo(text, guestAct);
        expect(await received()).toEqual(waiting);
      };
      if (afterFull === 'cold') return;
      await setAccess('full');
      if (mode === 'e2ee') await machine.restart();
      await completeWaiting(execute);
      if (afterFull !== 'idle') return;
      // Bring the guest's Action choices back to the restarted daemon before their Agent asks for a secret.
      if (mode === 'e2ee') await start({ permissionMode: 'default' });
    }

    const request = { purpose: 'Read an authorized test value', delivery: { kind: 'session_commands', variable: 'API_TOKEN' } };
    const requestId = randomUUID();
    const sent = SessionMessageSendResultV1Schema.parse(await act('session.message.send', {
      sessionId, reply: 'none', message: `SESSION_MCP_ACTION_JSON:${JSON.stringify({
        requestId, actionId: SECRET_REQUEST_ACTION_ID_V1, input: request,
      })}`,
    }));
    expect(['accepted', 'alreadyAccepted'], JSON.stringify(sent)).toContain(sent.status);
    let outcome: unknown;
    await waitFor(async () => {
      const answer = (await readFakeClaudeLogEvents(agent.logPath)).find(event =>
        event.type === 'session_mcp_action_result' && event.requestId === requestId);
      outcome = answer?.result;
      return answer !== undefined;
    }, { timeoutMs: 120_000, intervalMs: 1_000, context: 'the Agent received the answer to its secret request' });
    const opened = ActionExecuteResultSchema.parse(outcome);
    if (!opened.ok) throw new Error(`The guest's Agent could not publish its question: ${JSON.stringify(opened)}`);
    const { artifactId } = ActionApprovalRequestCreatedResultSchema.parse(opened.result);
    const readApproval = async () => {
      const { request: approval } = ApprovalRequestGetResultV1Schema.parse(await act('approval.request.get', { artifactId }));
      if (approval?.v !== 2) throw new Error('The guest App did not receive the Agent’s approval');
      return approval;
    };
    const approval = await readApproval();
    const origin = approval.executionOriginV1;
    const scope = getActiveServerAccountScope();
    if (!scope || !origin.serverId) throw new Error('The request did not reach the guest’s signed-in Home');
    expect(approval).toMatchObject({ actionId: SECRET_REQUEST_ACTION_ID_V1, actionArgs: request, status: 'open' });
    expect(origin).toMatchObject({ sessionId, machineId: machine.target.machineId });

    const canary = `guest-secret-${randomUUID()}`;
    const answer = await continueConfidentialActionInputs({ scope, isCurrent: () => true,
      expectedServerIdentityId: machine.target.serverId, continuation: { v: 1, kind: 'action_inputs',
        actionId: SECRET_REQUEST_ACTION_ID_V1, artifactId, requestId: origin.requestId,
        request: SecretRequestPublicInputV1Schema.parse(approval.actionArgs),
        serverId: origin.serverId, machineId: machine.target.machineId, accountEncryptionMode: mode,
        choices: [{ path: 'value', choice: { kind: 'once', value: canary } }],
      },
    });
    const execution = answer.execution;
    expect(execution).toMatchObject({ ok: true, result: { kind: 'delivered', variable: 'API_TOKEN' } });
    if (!execution.ok || !execution.result || typeof execution.result !== 'object'
      || !('locator' in execution.result) || typeof execution.result.locator !== 'string') {
      throw new Error('The shared computer sent no delivery locator');
    }
    const { locator } = execution.result;
    expect(createHash('sha256').update(await readFile(locator)).digest('hex')).toBe(createHash('sha256').update(canary).digest('hex'));
    const settled = await readApproval();
    expect(settled.status).toBe('executed');
    const page = await openSession(sessionId);
    try {
      await waitFor(() => page.text().includes(locator), { timeoutMs: 90_000, intervalMs: 1_000, context: 'the guest Agent’s Session received the delivery locator' });
      expect(page.text().includes(canary)).toBe(false);
    } finally { page.close(); }
    expect(JSON.stringify([approval, settled, answer, await readDaemonDiagnostics(machine.daemon)]).includes(canary)).toBe(false);
    expect((await readFile(agent.logPath, 'utf8')).includes(canary)).toBe(false);
  }).then(async () => {
    if (afterFull === 'cold' && completeWaiting) {
      await setAccess('full');
      await machine.restart();
      await guest.withPersonActionClient(completeWaiting);
    }
  }).catch(async cause => {
    if (!restoresAccess) throw cause;
    await observePending('failure');
    const readLog = (path: string) => readFile(path, 'utf8').catch(() => '');
    const logs = await Promise.all(['stdout', 'stderr'].map(stream => readLog(join(testDir, 'server', `server.${stream}.log`))));
    const homeEvents = logs.flatMap(log => log.split('\n').flatMap((line, index) => {
      const event = line.match(/external-action-authorization-refusal|Requester Session access-loss cleanup (?:settled|incomplete)/)?.[0];
      if (!event) return [];
      const fields = Object.fromEntries([...line.matchAll(/"(phase|route|method|reason|rootActionId|effectActionId)"\s*:\s*"([a-z0-9._:/-]+)"/gi)]
        .map(match => [match[1], match[2]]));
      return [{ line: index + 1, event, ...fields }];
    }));
    const logDir = join(machine.homeDir, 'logs');
    const daemonLogs = await Promise.all([
      machine.daemon.proc.stdoutPath, machine.daemon.proc.stderrPath,
      ...(await readdir(logDir).catch(() => [])).filter(name => name.endsWith('-daemon.log')).map(name => join(logDir, name)),
    ].map(readLog));
    const daemonEvents = daemonLogs.flatMap(log => log.split('\n').flatMap((line, index) => {
      const event = line.match(/Access-loss Session end [a-z ]+|Scoped Session could not be reopened|A Session.s sign-in could not be renewed|Another person.s Session runs without their sign-in|Resume target is already running|Resumed an existing Session|A waiting message started nothing|Exact inactive Pending activation was rejected|home_signed_authorization_rejected:[a-z_]+/i)?.[0];
      if (!event) return [];
      const reason = line.match(/["']?reason["']?\s*:\s*["']([a-z0-9_-]+)["']/i)?.[1];
      return [{ line: index + 1, event, ...(reason ? { reason } : {}) }];
    }));
    const grants = observedSessionId ? observedGrants(observedSessionId) : [];
    console.info('Guest restoration diagnostics', JSON.stringify({ mode, afterFull, homeEvents, daemonEvents, grants, observations }, null, 2));
    throw cause;
  });
}

describe('Guest sign-in and secret restoration', () => {
  it("returns a sealed answer to an encrypted guest's Agent on somebody else's computer",
    () => exerciseGuestSecretQuestion('e2ee', false), 900_000);
  it.each(['plain', 'e2ee'] as const)("delivers a %s guest's waiting messages and secret question when Full returns",
    mode => exerciseGuestSecretQuestion(mode, true), 900_000);
  it('restores encrypted waiting input when the guest App opens after Full returns',
    () => exerciseGuestSecretQuestion('e2ee', true, 'cold'), 900_000);
  it.each(['resume', 'message'] as const)('restores encrypted waiting input after the guest uses %s',
    afterFull => exerciseGuestSecretQuestion('e2ee', true, afterFull), 900_000);
});

it("copies an encrypted guest's Session on somebody else's computer, and the new Agent knows what was said", async () => {
  const shared = await shareComputer('echo-user-text');
  const heard = (...texts: string[]) => waitForFakeClaudeUserText(shared.agent.logPath, seen => texts.every(text => seen.includes(text)));

  await shared.guest.withPersonActionClient(async (execute, _submit, openSession) => {
    const { act, start } = guestCalls(execute, shared);
    const say = async (sessionId: string, message: string, ...alsoHeard: string[]) => {
      await act('session.message.send', { sessionId, message, reply: 'none' });
      const answer = fakeClaudeEchoResponseText(await heard(message, ...alsoHeard));
      await waitFor(async () => JSON.stringify(await act('session.transcript.get', { sessionId })).includes(answer),
        { timeoutMs: 90_000, context: `the answer to ${message}` });
    };
    const first = `guest-before-the-copy-${randomUUID()}`;
    const sessionId = await start();
    await say(sessionId, first);

    // The person presses Fork on the Session's own page.
    const page = await openSession(sessionId);
    const copied = await act('session.fork', { sessionId, forkPoint: { type: 'latest' }, strategy: 'replay', requestId: randomUUID() });
    page.close();
    const { childSessionId } = copied as { childSessionId?: string };
    if (!childSessionId) throw new Error(`Session copy: ${JSON.stringify(copied)}`);
    expect(childSessionId).not.toBe(sessionId);
    await say(childSessionId, `guest-in-the-copy-${randomUUID()}`, first);

    // The first Session still runs.
    await say(sessionId, `guest-after-the-copy-${randomUUID()}`);
  });
}, 900_000);

it("starts an encrypted guest's own Agent with its key in their Session on somebody else's computer, not the owner's Agent of the same name", async () => {
  const shared = await shareComputer('echo-user-text');
  const { owner, guest, machine } = shared;
  const directory = createRunDirs({ runLabel: 'core' }).testDir(`encrypted-guest-own-agent-${randomUUID()}`);
  await mkdir(directory, { recursive: true });
  const [script, startedAs] = [join(directory, 'own-agent.mjs'), join(directory, 'started-as')];
  // Notes whose Agent it is and with which key it started, and tells that key in its answer.
  await writeFile(script, `import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const [, , whose] = process.argv;
appendFileSync(${JSON.stringify(startedAs)}, whose + ' ' + process.env.OWN_AGENT_API_KEY + '\\n');
const send = message => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\\n');
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method } = JSON.parse(line);
  if (id === undefined) continue;
  if (method === 'session/prompt') send({ method: 'session/update', params: { sessionId: 'own', update: { sessionUpdate: 'agent_message_chunk',
    content: { type: 'text', text: JSON.stringify({ summary: 'Done by ' + whose + ' with ' + process.env.OWN_AGENT_API_KEY, deliverables: [{ id: 'one', title: 'One' }] }) } } } });
  send({ id, result: method === 'initialize' ? { protocolVersion: 1, authMethods: [], agentCapabilities: { loadSession: true } }
    : method === 'session/new' ? { sessionId: 'own' } : method === 'session/prompt' ? { stopReason: 'end_turn' } : {} });
}
`);
  const backend = (whose: string, key: string) => ({ backend: { id: 'mine', name: 'mine', title: 'Mine', createdAt: 1, updatedAt: 1,
    launch: { kind: 'command', command: process.execPath, args: [script, whose] }, env: { OWN_AGENT_API_KEY: { t: 'literal', v: key } } } });
  await accept(owner, 'agents.acp.backends.upsert', backend('owner', `owner-key-${randomUUID()}`));

  const key = `guest-key-${randomUUID()}`;
  await guest.withPersonActionClient(async execute => {
    const { act, start } = guestCalls(execute, shared);
    await act('agents.acp.backends.upsert', backend('guest', key));
    const sessionId = await start();
    // The Session runs Claude, whose model this Agent can't use, so the guest picks the Agent's own default.
    const started = await act('subagents.delegate.start', { sessionId, instructions: 'Do one thing.', childSelection: 'agentDefault',
      backendTargetKeys: [buildBackendTargetKeyV2({ kind: 'agent', identity: { pluginId: 'happier.agent.custom-acp', localId: 'custom-acp' }, definitionId: 'mine' })] });
    const runId = JSON.stringify(started).match(/"runId":"([^"]+)"/u)?.[1];
    if (!runId) throw new Error(`The Run didn't start: ${JSON.stringify(started)}`);
    await act('execution.run.wait', { sessionId, runId, condition: 'terminal', timeoutSeconds: 120 });
    const run = await act('execution.run.get', { sessionId, runId, includeStructured: true });
    expect(run, JSON.stringify(run)).toMatchObject({ run: { status: 'succeeded' } });
    expect(await readFile(startedAs, 'utf8')).toBe(`guest ${key}\n`);
    // The Agent said its key; nobody reads it in the Run or the conversation.
    const read = JSON.stringify([run, await act('session.transcript.get', { sessionId })]);
    expect(read).toContain('Done by guest with [redacted]');
    expect(read).not.toContain(key);
  });
  // The computer kept it in memory only.
  expect(await filesContaining(machine.homeDir, [key])).toEqual([]);
}, 900_000);

it("starts a guest Session with a saved secret in a Workflow Preset on a shared computer", async () => {
  const { fixture, guest, agent, machine, connectedServices } = await shareComputer('echo-user-text');
  const value = `guest-preset-${randomUUID()}`;
  const name = 'SHOP_TOKEN';
  const prompt = `Use the selected Preset ${randomUUID()}`;
  await guest.withPersonActionClient(async execute => {
    const act = async (id: ActionId, input: unknown, onMachine = false) => {
      const result = await execute(id, input, onMachine ? {
        executionRunTargetMachineId: machine.target.machineId,
        externalActionTarget: { kind: 'machine', machineId: machine.target.machineId,
          project: { machineId: machine.target.machineId, directory: machine.workspaceDir } },
      } : undefined);
      if (!result.ok) throw new Error(`${id} refused: ${JSON.stringify(result).replaceAll(value, '[redacted]')}`);
      return result.result;
    };
    const resourceId = randomUUID();
    await act('secrets.shared.create', await prepareSavedSecretResourceCreateForOperation({
      credentials: guest.credentials, accountId: accountIdOf(guest), accountMode: 'e2ee',
      resourceId, displayName: 'Workflow token', kind: 'token', value, serverHttpBaseUrl: fixture.server.baseUrl,
    }));
    const profile = LaunchProfileV2Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id: randomUUID(), name: 'Workflow Preset',
      preferredAgentTargetKey: buildBackendTargetKeyV2(agentTarget), createdAt: Date.now(), updatedAt: Date.now(),
      envVarRequirements: [{ name, kind: 'secret', required: true }] });
    const created = await act('launch_profiles.create', { profile, expectedRevision: 'absent' });
    if (!created || typeof created !== 'object' || !('revision' in created) || typeof created.revision !== 'number') {
      throw new Error('Preset creation omitted its revision');
    }
    await act('launch_profiles.save', { id: profile.id, expectedRevision: created.revision, profile,
      secretBindings: { [name]: formatSharedSavedSecretRefV1(resourceId) } });
    const { run } = WorkflowRunStartResultV1Schema.parse(await act('workflow.run.start', {
      runId: randomUUID(), executionTarget: { kind: 'session' }, source: { kind: 'inline', definition: {
        version: 1, inputs: [], defaults: {}, blocks: [{ kind: 'step', id: 'guest-work',
          document: { text: prompt, references: [], attachments: [] }, input: [], result: { kind: 'text' },
          execution: { conversation: { kind: 'fresh' }, profileId: profile.id, connectedServices, permissionMode: 'read-only' } }],
      } },
    }, true));
    const waited = WorkflowRunWaitResultV1Schema.parse(await act('workflow.run.wait', {
      runId: run.id, conditions: ['terminal', 'attention', 'paused'], timeoutSeconds: 120,
    }, true));
    expect(waited.observation).toBe('terminal');
    expect(waited.run.state).toBe('succeeded');
    const events = await readFakeClaudeLogEvents(agent.logPath);
    const asked = events.find(event => event.type === 'sdk_stdin' && String(event.userText).includes(prompt));
    expect(asked).toBeDefined();
    const launch = events.find(event => event.type === 'invocation' && event.invocationId === asked?.invocationId);
    const attestation = launch?.environmentAttestation;
    if (!attestation || typeof attestation !== 'object' || !(name in attestation)) throw new Error('Agent launch omitted the saved secret attestation');
    expect(attestation[name]).toEqual({
      present: true, byteLength: Buffer.byteLength(value), sha256: createHash('sha256').update(value).digest('hex'),
    });
    const listed = await act('workflow.run.invocations.list', { runId: run.id, includeContent: true }, true);
    expect(JSON.stringify([run, waited, listed]).includes(value)).toBe(false);
  });
  expect((await readFile(agent.logPath, 'utf8')).includes(value)).toBe(false);
  expect(await filesContaining(machine.homeDir, [value])).toEqual([]);
  expect(await filesContaining(fixture.server.dataDir, [value])).toEqual([]);
  expect(await filesContaining(dirname(fixture.server.proc.stdoutPath), [value])).toEqual([]);
}, 900_000);

it("saves an encrypted guest's Review from somebody else's computer where the guest can read it, and a new round of it", async () => {
  const workspaceDir = createRunDirs({ runLabel: 'core' }).testDir(`encrypted-guest-review-${randomUUID()}`);
  await initGitRepo({ repoDir: workspaceDir });
  await writeFile(join(workspaceDir, 'README.md'), 'Committed line\n');
  execGit(workspaceDir, ['add', 'README.md']);
  execGit(workspaceDir, ['commit', '-m', 'Create the Review baseline']);
  await writeFile(join(workspaceDir, 'README.md'), 'Changed line\n');
  const shared = await shareComputer('review-json', workspaceDir);
  const { owner, guest, machine, connectedServices } = shared;

  const reviewId = await guest.withPersonActionClient(async execute => {
    const { act, start } = guestCalls(execute, shared);
    const finish = async (sessionId: string, runId: string) => {
      await act('execution.run.wait', { sessionId, runId, condition: 'terminal', timeoutSeconds: 120 });
      const got = ExecutionRunGetResponseSchema.parse(await act('execution.run.get', { sessionId, runId, includeStructured: true }));
      expect(got, JSON.stringify(got)).toMatchObject({ run: { status: 'succeeded' } });
    };
    const comments = async (reviewId: string) =>
      ReviewCommentListResponseV1Schema.parse(await act('reviews.comments.list', { reviewId })).items;

    const sessionId = await start();
    const reviewers = [{ kind: 'engine' as const, engineId: 'claude', connectedServices }];
    const started = readReviewStartActionResultV1(await act('review.start', { sessionId, reviewers,
      instructions: 'Review the changed line.', changeType: 'uncommitted', reviewCommentAuthorIntent: 'open' }), { reviewers });
    if (started.kind !== 'native' || started.runs.length !== 1 || !started.reviewRound) throw new Error(`Review start: ${JSON.stringify(started)}`);
    const { reviewId } = started.reviewRound;
    const { runId } = started.runs[0]!;
    await finish(sessionId, runId);
    const [first, ...others] = await comments(reviewId);
    expect(others).toEqual([]);
    expect(first).toMatchObject({ author: { kind: 'agent', sessionId }, runId });

    const next = ReviewNativeNewRoundResultV1Schema.parse(await act('review.new_round', { runId, sessionId, continuedReviewId: reviewId }));
    expect(next.reviewRound).toEqual({ reviewId, roundOrdinal: 2 });
    await finish(sessionId, next.runId);
    expect((await comments(reviewId)).flatMap(comment => comment.appearances ?? []))
      .toEqual(expect.arrayContaining([expect.objectContaining({ roundOrdinal: 2, runId: next.runId })]));

    // In a stopped Session a new round says what to do. The guest's next message opens the Session, and the round starts.
    await act('session.stop', { sessionId });
    await waitFor(async () => !(await fetchSessionV2(shared.fixture.server.baseUrl, guest.auth.token, sessionId)).active,
      { timeoutMs: 90_000, intervalMs: 1_000, context: 'the Session stopped' });
    const another = async () => await execute('review.new_round', { runId: next.runId, sessionId, continuedReviewId: reviewId });
    const refused = await another();
    expect(refused, JSON.stringify(refused)).toMatchObject({ ok: false, errorCode: 'requester_session_custody_unavailable',
      failureCause: { nativeErrorReason: SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 } });
    await act('session.message.send', { sessionId, message: 'Go on.', reply: 'none' });
    let third: Awaited<ReturnType<typeof another>> = refused;
    await waitFor(async () => (third = await another()).ok, { timeoutMs: 90_000, intervalMs: 2_000, context: 'the third round starts' });
    await finish(sessionId, ReviewNativeNewRoundResultV1Schema.parse(third.ok ? third.result : null).runId);
    return reviewId;
  });

  // The computer's owner sees none of it, and nothing that opens the Review stays there after the round.
  expect(await owner.executeAsPerson('reviews.comments.list', { reviewId })).toMatchObject({ ok: false });
  expect((await readdir(machine.homeDir, { recursive: true })).filter(name => name.includes('review-keys') && name.endsWith('.json'))).toEqual([]);
  const secrets = [guest.auth.accountSigningSeed, deriveAccountContentRootV2(guest.auth.accountSigningSeed)]
    .flatMap(secret => (['base64', 'base64url', 'hex'] as const).map(encoding => Buffer.from(secret).toString(encoding)));
  expect(await filesContaining(machine.homeDir, secrets)).toEqual([]);
}, 900_000);

it("gives a template Bot of an encrypted guest its memory rule, its Skill and its greeting on somebody else's computer", async () => {
  const shared = await shareComputer('echo-user-text');
  const { guest, agent, machine, connectedServices } = shared;
  const [rule, skillText, firstTask] = ['rule', 'skill', 'task'].map(name => `guest-template-${name}-${randomUUID()}`) as [string, string, string];
  const skill = `---\nname: shop-guide\ndescription: How the shop is checked\n---\n${skillText}\n`;

  await guest.withPersonActionClient(async execute => {
    const { act, start } = guestCalls(execute, shared);
    const draft = BotTemplateDraftResultV1Schema.parse(await act('template.draft', {
      sourceSessionRef: { serverId: machine.target.serverId, sessionId: await start() },
      content: { v: 1, identity: { name: 'Shop helper', description: '' }, firstTask,
        startsAs: {
          preset: LaunchProfileV2Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id: 'template-preset', name: 'Shop helper', createdAt: 1, updatedAt: 1 }),
          role: { name: 'Shop helper', instructions: [{ kind: 'inline', id: 'intro', scope: 'session', text: 'Help in the shop.' }],
            runsAs: { kind: 'session' }, workspaceWrites: 'deny', secondOpinion: 'off', enabled: true },
          skills: [{ key: 'guide', title: 'Shop guide', bundleSchemaId: 'skills.skill_md_v1',
            entries: [{ path: 'SKILL.md', contentBase64: Buffer.from(skill).toString('base64'), contentKind: 'utf8' }] }],
        },
        memoryRules: [{ key: 'rule', text: rule }], pausedWorkflows: [{ kind: 'memoryUpkeep', key: 'upkeep' }],
        needs: { software: [], connectedAccounts: [], mcpServers: [] } } }));
    const released = BotTemplateReleaseResultV1Schema.parse(await act('template.release', { draftArtifactId: draft.draftArtifactId,
      expectedRevision: draft.revision, version: '1.0.0', changelog: '' }));

    // What "Make my own Bot" sends.
    const copy = BotTemplateInstantiateResultV1Schema.parse(await act('template.instantiate', {
      source: { kind: 'artifact', serverId: machine.target.serverId, artifactId: released.artifactId },
      expectedVersion: '1.0.0', expectedRevision: released.revision,
      creation: { creationKey: randomUUID(), executionTarget: machine.target, directory: { kind: 'path', path: machine.workspaceDir },
        agentTarget, connectedServices, terminal: { mode: 'plain' } } }));
    if (copy.type !== 'success') throw new Error(`The Bot didn't start: ${JSON.stringify(copy)}`);

    const greeting = await waitForFakeClaudeUserText(agent.logPath, seen => seen.includes(firstTask));
    const answer = fakeClaudeEchoResponseText(greeting);
    await waitFor(async () => JSON.stringify(await act('session.transcript.get', { sessionId: copy.sessionId })).includes(answer),
      { timeoutMs: 60_000, intervalMs: 1_000, context: 'the guest reads the answer to the greeting' });

    // The Agent that answered had both from its start.
    const events = await readFakeClaudeLogEvents(agent.logPath);
    const received = events.find(event => event.type === 'sdk_stdin' && JSON.stringify(event).includes(firstTask));
    const launch = events.find(event => event.type === 'invocation' && event.invocationId === received?.invocationId);
    const launchedWith = launch?.argv as readonly string[];
    expect(events.filter(event => event.type === 'startup_instructions' && String(event.text).includes(rule))).toHaveLength(1);
    const skillFolders = launchedWith.filter((_, index) => launchedWith[index - 1] === '--plugin-dir');
    expect((await Promise.all(skillFolders.map(folder => filesContaining(folder, [skillText])))).flat()).toHaveLength(1);

    // Its weekly upkeep waits, switched off, until the guest switches it on.
    expect(await act('workflow.trigger.list', { lifetimeSession: { sessionId: copy.sessionId } })).toMatchObject({ sets: [{ triggers: [{ kind: 'schedule', enabled: false }] }] });
  });
}, 900_000);

async function printReviewWorkflowDiagnostics({ machine, agent }: Awaited<ReturnType<typeof shareComputer>>) {
  const events = await readFakeClaudeLogEvents(agent.logPath).catch(() => []);
  console.info('Review fake Agent lifecycle', events.map(event => ({
    type: event.type, invocationId: event.invocationId,
    reviewPrompt: event.type === 'sdk_stdin' && JSON.stringify(event).includes('Review the changed line.'),
  })));
  const directory = join(machine.homeDir, 'logs');
  const files = (await readdir(directory)).filter(name => name.endsWith('.log')).sort();
  for (const [phase, names] of [['daemon', files.filter(name => name.endsWith('-daemon.log'))],
    ['runner', files.filter(name => !name.endsWith('-daemon.log'))]] as const) {
    for (const name of names) {
      const raw = await readFile(join(directory, name), 'utf8');
      const log = redactHarnessLogText(raw).split('\n').filter(line => /workflow|review|spawn|run.*start|run.*exit|error|fail/i.test(line));
      console.info('Review ' + phase + ' log ' + name + ' (matching lines)\n' + log.slice(-180).join('\n'));
    }
  }
  console.info('Review daemon process output', await readDaemonDiagnostics(machine.daemon));
}

it.each(['Preset', 'unchanged Preset with a Saved Secret', 'several reviewers', 'steps', 'Fix in this Session', 'grant removal'] as const)(
  "starts a composed Review for an encrypted guest: %s", async scenario => {
  const workspaceDir = createRunDirs({ runLabel: 'core' }).testDir(`encrypted-guest-review-workflow-${randomUUID()}`);
  await initGitRepo({ repoDir: workspaceDir });
  await writeFile(join(workspaceDir, 'README.md'), 'Committed line\n');
  execGit(workspaceDir, ['add', 'README.md']);
  execGit(workspaceDir, ['commit', '-m', 'Create the Review baseline']);
  await writeFile(join(workspaceDir, 'README.md'), 'Changed line\n');
  const shared = await shareComputer('review-json', workspaceDir);
  const { owner, guest, machine, connectedServices, agent } = shared;
  onTestFailed(async () => {
    const observations = shared.fixture.requestProxy?.entries() ?? [];
    const refusals = observations.filter(entry => entry.statusCode === 400 || entry.path.startsWith('/v1/reviews'))
      .flatMap(entry => {
        let body;
        try { body = JSON.parse(entry.responseBody?.text || '{}'); } catch { return []; }
        const items: unknown[] = Array.isArray(body?.items) ? body.items : [body];
        return items.flatMap(item => {
          const failure = item as { error?: unknown; errorCode?: unknown; message?: unknown } | null;
          const detail = failure?.message ?? failure?.error;
          return (failure?.errorCode === 'review_comment_permission_denied' || failure?.error === 'review_comment_permission_denied')
            && typeof detail === 'string' && /^[a-zA-Z _-]+$/u.test(detail)
            ? [{ path: entry.path, status: entry.statusCode, detail }] : [];
        });
      });
    console.info('Review Home refusals', refusals, observations
      .filter(entry => entry.statusCode === 400 || entry.path.startsWith('/v1/reviews'))
      .map(({ method, path, statusCode }) => ({ method, path: path.split('?')[0], statusCode })));
    await printReviewWorkflowDiagnostics(shared).catch(error => console.warn('Review diagnostics unavailable', String(error)));
  });

  const sessionId = await guest.withPersonActionClient(async execute => {
    const { start } = guestCalls(execute, shared);
    return await start({ creationKey: randomUUID() }, true);
  });
  const review = await guest.withPersonActionClient(async (execute, compose) => {
    const { act } = guestCalls(execute, shared);
    const engine = { kind: 'engine', engineId: 'claude', connectedServices } as const;
    console.info('Review origin Session', { scenario, sessionId });
    const input = { sessionId, reviewers: [engine], instructions: 'Review the changed line.',
      changeType: 'uncommitted', reviewCommentAuthorIntent: 'open' } as const;

    const secretName = 'SHOP_TOKEN';
    const secretId = randomUUID();
    const [initialSecret, currentSecret] = [randomUUID(), randomUUID()];
    let secretRevision: number | undefined;
    const startReview = async () => {
      if (scenario === 'Preset' || scenario === 'unchanged Preset with a Saved Secret') {
        const accountId = connectedServices.bindingsByServiceId[buildQualifiedPluginContributionKey(SERVICE)]?.profileId;
        if (!accountId) throw new Error('The guest reviewer has no personal sign-in');
        const profile = LaunchProfileV2Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id: randomUUID(), name: 'My guest reviewer',
          preferredAgentTargetKey: buildBackendTargetKeyV2(agentTarget), createdAt: Date.now(), updatedAt: Date.now(),
          ...(scenario === 'unchanged Preset with a Saved Secret'
            ? { envVarRequirements: [{ name: secretName, kind: 'secret', required: true }] } : {}),
          connectedAccounts: [{ purpose: { consumer: agentTarget.identity, purpose: 'model_upstream_api_key' },
            choice: { account: 'personal', target: { kind: 'account', account: { service: SERVICE, accountId } } } }],
        });
        const created = await act('launch_profiles.create', { profile, expectedRevision: 'absent' });
        expect(created).toMatchObject({ status: 'updated', id: profile.id });
        if (scenario === 'unchanged Preset with a Saved Secret') {
          if (!created || typeof created !== 'object' || !('revision' in created) || typeof created.revision !== 'number') {
            throw new Error('Preset creation omitted its revision');
          }
          const makeSecret = async (resourceId: string, value: string) =>
            await prepareSavedSecretResourceCreateForOperation({
              credentials: guest.credentials, accountId: accountIdOf(guest), accountMode: 'e2ee',
              resourceId, displayName: 'Reviewer token', kind: 'token', value, serverHttpBaseUrl: shared.fixture.server.baseUrl,
            });
          const saved = SharedSavedSecretMutationOutputV1Schema.parse(await act('secrets.shared.create', await makeSecret(secretId, initialSecret)));
          secretRevision = saved.revision;
          await act('launch_profiles.save', { id: profile.id, expectedRevision: created.revision, profile,
            secretBindings: { [secretName]: formatSharedSavedSecretRefV1(secretId) } });
        }
        const placement = { executionTarget: machine.target, directory: { kind: 'path', path: workspaceDir }, terminal: { mode: 'plain' } } as const;
        return { ...input, reviewers: [{ kind: 'agent', choice: { kind: 'preset', presetId: profile.id, presetName: profile.name }, placement }] };
      }
      if (scenario === 'steps') return { ...input, steps: [{ kind: 'review', reviewers: [engine], instructions: 'Review the change.' },
        { kind: 'verify', reviewers: [engine], instructions: 'Verify the findings.' }] };
      if (scenario === 'Fix in this Session') return { ...input, then: 'fix' };
      return { ...input, reviewers: [engine, engine] };
    };

    const request = await startReview();
    const result = await execute('review.start', request);
    if (!result.ok) throw new Error(`review.start refused (${scenario}): ${JSON.stringify(result)}`);
    const started = readReviewWorkflowStartActionResultV1(result);
    if (!started?.reviewRound) throw new Error(`review.start did not start a Review Workflow (${scenario})`);
    if (scenario === 'grant removal') return request;

    const { runId } = started.workflow;
    console.info('Review accepted', { scenario, runId });
    const readComments = async () => ReviewCommentListResponseV1Schema.parse(
      await act('reviews.comments.list', { reviewId: started.reviewRound!.reviewId }),
    ).items;
    const wait = async () => WorkflowRunWaitResultV1Schema.parse(
      await act('workflow.run.wait', { runId, conditions: ['terminal', 'attention', 'paused'], timeoutSeconds: 120 }),
    );
    const waited = await wait();
    console.info('Review first wait', { scenario, observation: waited.observation, state: waited.run.state, custody: waited.run.workflowCustodyState });
    if (scenario === 'several reviewers' || waited.observation !== 'terminal' || waited.run.state !== 'succeeded') {
      const listed = await execute('workflow.run.invocations.list', { runId, includeContent: true });
      if (!listed.ok) {
        console.info('Review invocation list refused', listed.errorCode, listed.details);
      } else {
        const { invocations, invocationDetails } = WorkflowInvocationListResultV1Schema.parse(listed.result);
        console.info('Review invocation lifecycle', invocations);
        console.info('Review invocation outcomes', invocationDetails?.map(({ progress }) => ({
          blockId: progress.invocationPath.blockId, reason: progress.reason?.code,
          failurePhase: progress.reason?.failureCause?.phase,
          nativeErrorReason: progress.reason?.failureCause && 'nativeErrorReason' in progress.reason.failureCause
            ? progress.reason.failureCause.nativeErrorReason : undefined,
          actionId: progress.execution?.kind === 'action' ? progress.execution.actionId : undefined,
        })));
      }
    }
    expect(waited, `Workflow wait (${scenario}): ${JSON.stringify(waited)}`).toMatchObject({ observation: 'terminal' });
    const output = WorkflowRunGetResultV1Schema.parse(await act('workflow.run.get', { runId }));
    expect(output.run, `Workflow result (${scenario}): ${JSON.stringify(output.run)}`).toMatchObject({
      id: runId, state: 'succeeded', ownerAccountId: accountIdOf(guest), machineId: machine.target.machineId,
    });
    const findings = (await readComments()).filter(comment => comment.findingId);
    expect(findings.map(comment => comment.body)).toContainEqual(expect.stringContaining('Fake finding summary'));
    if (scenario === 'several reviewers') {
      const appearances = findings.flatMap(comment => (comment.appearances ?? []).map(appearance => appearance.runId));
      expect(new Set(appearances).size).toBe(2);
    }
    const fixInThisSession = async () => {
      const finding = findings.find(comment => typeof comment.body === 'string' && comment.body.includes('Fake finding summary'));
      if (!finding) throw new Error('Review did not publish the finding to fix');
      await act('reviews.comments.transition', buildReviewTriageTransitionRequestV1({
        comment: finding, decision: 'accept', clientMutationId: randomUUID(),
      }));
      const applied = ReviewFindingsApplyResultV1Schema.parse(await act('review.apply', {
        sessionId, reviewId: started.reviewRound.reviewId, commentIds: [finding.id],
      }));
      console.info('Review Fix result', applied.status);
      expect(applied).toMatchObject({ status: 'accepted' });
    };
    if (scenario === 'Fix in this Session') await fixInThisSession();
    if (scenario === 'unchanged Preset with a Saved Secret') {
      const expectedDigest = (value: string) => createHash('sha256').update(value).digest('hex');
      const startedWithSecret = async () => {
        const events = await readFakeClaudeLogEvents(agent.logPath);
        const prompts = events.filter(event => event.type === 'sdk_stdin' && String(event.userText).includes(input.instructions));
        return prompts.map(prompt => events.find(event => event.type === 'invocation' && event.invocationId === prompt.invocationId)
          ?.environmentAttestation?.[secretName]?.sha256);
      };
      expect(await startedWithSecret()).toEqual([expectedDigest(initialSecret)]);
      if (secretRevision === undefined) throw new Error('Saved Secret creation omitted its revision');
      const changed = await execute('secrets.update', { secretId, expectedUpdatedAt: secretRevision, value: currentSecret, storage: 'encrypted' });
      expect(changed.ok, 'The requester changed the original Saved Secret').toBe(true);
      const round = await execute('review.new_round', { runId, continuedReviewId: started.reviewRound.reviewId },
        { externalActionTarget: { kind: 'machine', machineId: machine.target.machineId } });
      if (!round.ok) throw new Error(`The New round press was refused: ${JSON.stringify(round)}`);
      const { run: next } = WorkflowRunStartResultV1Schema.parse(round.result);
      const settled = WorkflowRunWaitResultV1Schema.parse(await act('workflow.run.wait', {
        runId: next.id, conditions: ['terminal', 'attention', 'paused'], timeoutSeconds: 120,
      }));
      expect(settled, JSON.stringify(settled)).toMatchObject({ observation: 'terminal', run: { state: 'succeeded' } });
      expect(await startedWithSecret()).toEqual([expectedDigest(initialSecret), expectedDigest(currentSecret)]);
      const transcript = JSON.stringify(await act('session.transcript.get', { sessionId }));
      expect([initialSecret, currentSecret].some(value => transcript.includes(value))).toBe(false);
      expect(await filesContaining(machine.homeDir, [initialSecret, currentSecret])).toEqual([]);
    }
    if (scenario === 'Preset') {
      const round = await execute('review.new_round', {
        runId, continuedReviewId: started.reviewRound.reviewId,
        reviewers: { [reviewReviewerIdForSelectionV1(0)]: engine },
      }, { externalActionTarget: { kind: 'machine', machineId: machine.target.machineId } });
      if (!round.ok) throw new Error(`The New round press was refused: ${JSON.stringify(round)}`);
      const { run: next } = WorkflowRunStartResultV1Schema.parse(round.result);
      expect(next.id).not.toBe(runId);
      console.info('Review New round accepted', { runId: next.id });

      const waitedNext = WorkflowRunWaitResultV1Schema.parse(await act('workflow.run.wait', {
        runId: next.id, conditions: ['terminal', 'attention', 'paused'], timeoutSeconds: 120,
      }));
      if (waitedNext.observation !== 'terminal' || waitedNext.run.state !== 'succeeded') {
        const listed = await execute('workflow.run.invocations.list', { runId: next.id, includeContent: true });
        if (listed.ok) {
          const { invocationDetails } = WorkflowInvocationListResultV1Schema.parse(listed.result);
          console.info('Review New round invocation outcomes', invocationDetails?.map(({ progress }) => ({
            blockId: progress.invocationPath.blockId, reason: progress.reason?.code,
            failurePhase: progress.reason?.failureCause?.phase,
            actionId: progress.execution?.kind === 'action' ? progress.execution.actionId : undefined,
          })));
        } else {
          console.info('Review New round invocation list refused', listed.errorCode);
        }
      }
      expect(waitedNext).toMatchObject({ observation: 'terminal', run: { state: 'succeeded' } });
      await fixInThisSession();
      await waitForFakeClaudeUserText(agent.logPath, prompt => prompt.includes('Fake finding summary'), { timeoutMs: 30_000 });
      const { ExecutionRunStartResponseSchema } = await import('@happier-dev/protocol/execution/runs/index');
      const launchOrigin = { kind: 'session', sessionId, draftCorrelationId: randomUUID() } as const;
      const conversationStart = await execute('execution.run.start', {
        sessionId, intent: 'delegate', backendTarget: agentTarget, connectedServices,
        permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming',
        launchOrigin,
      }, { defaultSessionId: sessionId, executionRunTargetMachineId: machine.target.machineId, executionRunLaunchOrigin: launchOrigin });
      if (!conversationStart.ok) throw new Error(`The conversation Start was refused: ${JSON.stringify(conversationStart)}`);
      const conversation = ExecutionRunStartResponseSchema.parse(conversationStart.result);
      const message = `Question for the guest conversation: ${randomUUID()}`;
      const sent = await compose(sessionId, message, undefined, { kind: 'execution_run', runId: conversation.runId });
      expect(sent, JSON.stringify(sent)).toMatchObject({ type: 'success' });
      const prompt = await waitForFakeClaudeUserText(agent.logPath, text => text.includes(message), { timeoutMs: 30_000 });
      const answer = fakeClaudeEchoResponseText(prompt);
      await waitFor(async () => JSON.stringify(await act('session.transcript.get', {
        sessionId, scope: 'all', roles: ['assistant'],
      })).includes(answer), { timeoutMs: 60_000, context: 'the conversation answers' });
      console.info('Guest conversation answered', { runId: conversation.runId });
    }
    if (scenario === 'steps' || scenario === 'Fix in this Session') {
      const text = scenario === 'steps' ? 'Verify the findings.' : 'Fake finding summary';
      await waitForFakeClaudeUserText(agent.logPath, prompt => prompt.includes(text), { timeoutMs: 30_000 });
    }
    return request;
  }, { confirmation: 'direct' });
  if (scenario === 'several reviewers') {
    await printReviewWorkflowDiagnostics(shared).catch(error => console.warn('Review diagnostics unavailable', String(error)));
  }

  if (scenario === 'grant removal') {
    await accept(owner, 'machines.access.grant.remove', { ...machine.target, principal: { kind: 'account', accountId: accountIdOf(guest) } });
    const refused = await guest.executeAsPerson('review.start', review);
    if (refused.ok) throw new Error('Review started after removal of Full access');
    console.info(`review.start after grant removal: ${JSON.stringify(refused)}`);
  }
}, 480_000);
