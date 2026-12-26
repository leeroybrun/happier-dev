import { SCM_HOSTING_ACCOUNT_CHOICE_PURPOSE_ID } from '@happier-dev/plugin-sdk/scm/hosting';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as tar from 'tar';
import { createPluginActionPresentUserGate, ingestPluginManifestV2, normalizePluginActionInputHintsV2, PluginActionContributionV2Schema, PluginConnectedAccountDescriptorContributionV2Schema, PluginEventContributionV1Schema, PluginNotificationCategoryContributionV2Schema, pluginActionRequiresPresentUserIntent } from '@happier-dev/protocol';
import { assertTriageSourceContributionV1 } from '@happier-dev/triage-protocol/testing/v1';
import { describe, expect, it } from 'vitest';

import { resolveWindowsCommandInvocation } from '../../../../scripts/pipeline/lib/windows/resolveWindowsCommandInvocation.mjs';
import {
  GITHUB_BRAND_RESOURCE_ID,
  GITHUB_SECURITY_ALERT_ACTION_IDS_V1,
  GITHUB_TRIAGE_ACTION_IDS_V1,
  GITHUB_TRIAGE_DETAIL_ACTION_IDS_V1,
  GITHUB_TRIAGE_DETAIL_RENDERER_ID_V1,
  GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1,
  PLUGIN_MANIFEST,
} from './manifest.js';
import { GITHUB_PROJECT_READINESS_ACTION_ID_V1, GITHUB_CI_ACTION_IDS_V1, githubNativeActionId } from './actions/actionIds.js';
import { GITHUB_HOSTING_OPERATION_ACTION_IDS_V1 } from './actions/hostingActionIds.js';
import { GITHUB_DEPLOYMENT_MONITORING_OPEN_ACTION_ID } from './actions/deploymentMonitoring.js';
import { GITHUB_DEPLOYMENT_REVIEW_TARGET_ACTION_ID } from './actions/deploymentReviewProtocol.js';
import { LOCAL_ACT_ACTION_IDS } from './actions/local/contracts.js';
import { GITHUB_CONNECTED_ACCOUNT_ID } from './observations/githubProviderContracts.js';
import { GITHUB_CI_MOUNTED_ACTION_ID_V1 } from './actions/mounted.js';
import { GITHUB_OVERVIEW_TARGET_ACTION_ID } from './actions/overviewContracts.js';
import { GITHUB_RELEASE_ACTION_IDS_V1, GITHUB_RELEASE_MOUNTED_ACTION_ID_V1 } from './releases/contracts.js';
import { GITHUB_AUTOMATION_REPOSITORY_BASELINE_RESET_ACTION_ID, GITHUB_AUTOMATION_REPOSITORY_SETUP_ACTION_ID, GITHUB_CONNECTED_ACCOUNT_PURPOSE, GITHUB_DEPLOYMENT_REVIEW_SETUP_ACTION_ID } from './observations/githubProviderContracts.js';
import { GITHUB_CHECKS_SETUP_ACTION_ID } from './observations/githubChecksSource.js';
import { GITHUB_STAR_ACTIONS_V1 } from './stars/contribution.js';
import { GITHUB_NATIVE_READ_ACTIONS } from './triage/readActions.js';
import { GITHUB_FILE_VIEWED_ACTION_IDS_V1 } from './triage/fileViewedContracts.js';
import { GITHUB_AUTOMATION_EVENT_LOCAL_IDS } from './githubAutomationEvents.js';
import { GITHUB_REPOSITORY_DIRECTORY_ACTION_ID_V1 } from './repositories/directory.js';

const githubAccountHttpIds = [
  GITHUB_TRIAGE_ACTION_IDS_V1.create, GITHUB_TRIAGE_ACTION_IDS_V1.edit, GITHUB_TRIAGE_ACTION_IDS_V1.transition,
  ...Object.values(GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1),
  GITHUB_FILE_VIEWED_ACTION_IDS_V1.set,
  GITHUB_SECURITY_ALERT_ACTION_IDS_V1.dismissDependabot, GITHUB_SECURITY_ALERT_ACTION_IDS_V1.reopenDependabot,
  GITHUB_SECURITY_ALERT_ACTION_IDS_V1.dismissCodeScanning, GITHUB_SECURITY_ALERT_ACTION_IDS_V1.reopenCodeScanning,
];

it('advertises finite GitHub actions to Account hosts and keeps local transfers on the daemon', () => {
  const actions = new Map(PLUGIN_MANIFEST.contributes.actions?.map(action => {
    const declaration = PluginActionContributionV2Schema.parse(action);
    return [declaration.id, declaration.execution.target];
  }));
  const localActions: ReadonlySet<string> = new Set([
    GITHUB_CI_ACTION_IDS_V1.downloadArtifact,
    GITHUB_CI_ACTION_IDS_V1.downloadJobLog,
    GITHUB_RELEASE_ACTION_IDS_V1.downloadAsset,
    GITHUB_TRIAGE_ACTION_IDS_V1.prepareReviewWorkspace,
    GITHUB_TRIAGE_ACTION_IDS_V1.verifyReviewWorkspace,
  ]);
  const portableActions = [
    ...githubAccountHttpIds,
    ...Object.values(GITHUB_SECURITY_ALERT_ACTION_IDS_V1),
    ...Object.values(GITHUB_CI_ACTION_IDS_V1),
    ...Object.values(GITHUB_RELEASE_ACTION_IDS_V1),
  ].filter(id => !localActions.has(id));

  expect(portableActions.filter(id => actions.get(id) !== 'account')).toEqual([]);
  expect([...localActions].filter(id => actions.get(id) !== 'daemon')).toEqual([]);
});

it('starts a new repository Event baseline with one press or call, without a second question', () => {
  const admitted = ingestPluginManifestV2(PLUGIN_MANIFEST);
  if (!admitted.ok) throw new Error('Expected the GitHub manifest to be admitted');
  const action = admitted.manifest.contributes.actions?.find(
    candidate => candidate.id === GITHUB_AUTOMATION_REPOSITORY_BASELINE_RESET_ACTION_ID,
  );
  if (!action) throw new Error('Expected the Event baseline recovery Action');
  for (const surface of ['ui', 'agent', 'mcp'] as const) {
    expect(action.surfaces).toContain(surface);
    expect(pluginActionRequiresPresentUserIntent(action, surface)).toBe(false);
  }
});

it('declares the neutral pull request lifecycle source role for preview enrollment', () => {
  const result = ingestPluginManifestV2(PLUGIN_MANIFEST);
  if (!result.ok) throw new Error('Expected the GitHub manifest to be admitted');
  const event = result.manifest.contributes.events?.find(event => event.id === GITHUB_AUTOMATION_EVENT_LOCAL_IDS.pullRequestLifecycle);
  if (event?.kind !== 'event') throw new Error('Expected the GitHub pull request Event');
  expect(event.automation?.source).toMatchObject({ scmPullRequestLifecycle: { providerKind: 'github' } });
});

// Records the selection basis; it does not make the external source or terms immutable.
const GITHUB_BRAND_ASSET_PROVENANCE = {
  source: {
    publisher: 'GitHub',
    document: 'GitHub Logos',
    asset: 'GitHub Logos/PNG/GitHub_Invertocat_Black_Clearspace.png',
    url: 'https://github.com/logos',
  },
  termsUrl: 'https://github.com/logos',
  sha256: '581c35d9f3c3a10bba201f63a43ac59173e7b89b0bd2ff9070179205e2ffc26f',
} as const;

const BRAND_ASSET_ARCHIVE_PATH = 'assets/brand.png';
it.each([GITHUB_TRIAGE_ACTION_IDS_V1.prepareReviewWorkspace, GITHUB_TRIAGE_ACTION_IDS_V1.verifyReviewWorkspace])(
  'keeps workspace source %s observable until its typed result settles', id => {
    const action = PLUGIN_MANIFEST.contributes.actions?.find(action => action.id === id);
    expect(action).toMatchObject({ execution: { target: 'daemon' },
      operation: { version: 1, visibility: 'activity', progress: 'reported' } });
  },
);
it('asks only for the bound account and leaves review placement to the host without removing the agent workspace input', () => {
  const action = PLUGIN_MANIFEST.contributes.actions?.find(action => action.id === GITHUB_TRIAGE_ACTION_IDS_V1.prepareReviewWorkspace);
  const declaration = PluginActionContributionV2Schema.parse(action);
  // The authored field is the account the source is bound to; the host settles a complete draft that names it
  // (or the native service it offers) without a form.
  expect(declaration.inputHints?.fields).toEqual([
    expect.objectContaining({ path: 'instance.binding.account', widget: 'select', connectedAccountOptions: true }),
  ]);
  expect(normalizePluginActionInputHintsV2(undefined, declaration.inputSchema ?? undefined)?.fields?.some(field => field.path === 'workspace')).toBe(true);
});
it('takes the person’s own press as consent for the review workspace while agents and a saved Ask still ask', () => {
  const action = PluginActionContributionV2Schema.parse(PLUGIN_MANIFEST.contributes.actions?.find(action => action.id === GITHUB_TRIAGE_ACTION_IDS_V1.prepareReviewWorkspace));
  // Owner ruling "Agent actions: one shared flow" (2026-11-07): no second approval for the checkout the person asked for.
  expect(pluginActionRequiresPresentUserIntent(action, 'ui', undefined, 'present_user')).toBe(false);
  expect(pluginActionRequiresPresentUserIntent(action, 'ui', undefined, 'account_automation')).toBe(true);
  for (const surface of ['agent', 'mcp'] as const) expect(pluginActionRequiresPresentUserIntent(action, surface)).toBe(true);
  expect(pluginActionRequiresPresentUserIntent({ ...action, approvalRequiredByActionSettings: true }, 'ui', undefined, 'present_user')).toBe(true);
});
const NPM_PACK_TIMEOUT_MS = 60_000;
/**
 * The package-wide per-test budget is the same 60s this one test already
 * permits `npm pack` alone, leaving nothing for the temp-directory, extraction
 * and read work around it. Its budget is therefore the subprocess cap it allows
 * plus the ordinary package budget for that surrounding local work.
 */
const PACKED_BRAND_ASSET_TEST_TIMEOUT_MS = NPM_PACK_TIMEOUT_MS + 60_000;

async function readPackedGitHubBrandAsset(): Promise<Buffer> {
  const destination = await mkdtemp(join(tmpdir(), 'happier-github-brand-pack-'));
  try {
    const invocation = resolveWindowsCommandInvocation({
      command: 'npm',
      args: ['pack', '--ignore-scripts', '--json', '--pack-destination', destination],
    });
    const result = spawnSync(invocation.command, invocation.args, {
      cwd: new URL('../', import.meta.url),
      encoding: 'utf8',
      timeout: NPM_PACK_TIMEOUT_MS,
      ...(invocation.windowsVerbatimArguments === true ? { windowsVerbatimArguments: true } : {}),
    });
    if (result.error) {
      throw new Error(`npm pack could not start: ${result.error.message}`);
    }
    if (result.signal) {
      throw new Error(`npm pack was terminated by ${result.signal}`);
    }
    if (result.status !== 0) {
      throw new Error(`npm pack exited ${result.status}: ${result.stderr || result.stdout}`);
    }

    const packResults: unknown = JSON.parse(result.stdout);
    const archiveName = Array.isArray(packResults) && typeof packResults[0]?.filename === 'string'
      ? packResults[0].filename
      : null;
    expect(archiveName).not.toBeNull();

    const extractionDirectory = join(destination, 'extracted');
    await mkdir(extractionDirectory);
    await tar.x({ file: join(destination, archiveName!), cwd: extractionDirectory, strict: true });
    return await readFile(join(extractionDirectory, 'package', BRAND_ASSET_ARCHIVE_PATH));
  } finally {
    await rm(destination, { recursive: true, force: true });
  }
}

describe('GitHub SCM manifest', () => {
  it('opens the GitHub token page with the rights a pull request preview needs already chosen', () => {
    const account = PluginConnectedAccountDescriptorContributionV2Schema.parse(
      PLUGIN_MANIFEST.contributes.connectedAccountDescriptors?.find(account => account.id === GITHUB_CONNECTED_ACCOUNT_ID),
    );
    const mode = account.authentication.modes.find(candidate => candidate.id === 'fine-grained-pat');
    if (mode?.kind !== 'manual' || !mode.setup) throw new Error('Expected the fine-grained token guide');
    const url = new URL(mode.setup.url);
    expect(url.origin + url.pathname).toBe('https://github.com/settings/personal-access-tokens/new');
    // The watcher writes the repository webhook and the preview's commit status, and reads the source and pull request.
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      repository_hooks: 'write', statuses: 'write', contents: 'write', pull_requests: 'write',
    });
  });

  it('registers CI resource navigation on its real destinations without claiming Triage’s SCM card slot', () => {
    const views = PLUGIN_MANIFEST.contributes.ui!.views!;
    expect(views.filter(view => view.container === 'scmPullRequest')).toEqual([]);
    for (const targetKind of ['session', 'app'] as const) {
      const handlers = views.filter(view => view.target.kind === targetKind && 'resourceLinks' in view && view.resourceLinks?.some(link => link.kind === 'ciRun'));
      expect(handlers).toHaveLength(1);
      const handler = handlers[0]!;
      expect(handler.container).toBe(targetKind === 'session' ? 'detailsTab' : 'appPage');
      expect('resourceLinks' in handler && handler.resourceLinks).toEqual([{ kind: 'ciRun',
        urlPattern: expect.any(String), destination: handler.id }]);
      const link = 'resourceLinks' in handler ? handler.resourceLinks?.[0] : undefined;
      const url = 'https://github.com/octo-org/example-app/actions/runs/42?tab=checks#logs';
      expect(link && new RegExp(link.urlPattern).exec(url)?.[0]).toBe(url);
    }
  });

  it('opens deployment review from both localized notification buttons without a decision Action or page override', () => {
    const category = PluginNotificationCategoryContributionV2Schema.parse(
      PLUGIN_MANIFEST.contributes.notifications?.find(category => category.id === 'github-deployment-review'),
    );
    expect(category.buttons).toEqual([
      { id: 'allow', label: { key: 'plugins.github.deploymentReview.allow', fallback: 'Allow' }, effect: { kind: 'open' } },
      { id: 'deny', label: { key: 'plugins.github.deploymentReview.deny', fallback: 'Deny' }, effect: { kind: 'open' } },
    ]);
  });

  it('admits the complete published manifest with every purpose binding and event delivery contract', () => {
    const result = ingestPluginManifestV2(PLUGIN_MANIFEST);
    const diagnostics = result.ok ? [] : result.diagnostics.map(diagnostic => ({
      ...diagnostic,
      actionId: diagnostic.path?.[0] === 'contributes' && diagnostic.path[1] === 'actions'
        && typeof diagnostic.path[2] === 'number'
        ? PLUGIN_MANIFEST.contributes.actions?.[diagnostic.path[2]]?.id : undefined,
    }));
    expect(diagnostics).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('lets the GitHub checks Event select a connected Account and the exact pull request head', () => {
    const event = PluginEventContributionV1Schema.parse(
      PLUGIN_MANIFEST.contributes.events?.find(({ id }) => id === GITHUB_AUTOMATION_EVENT_LOCAL_IDS.checksFailed),
    );
    if (event.kind !== 'event') throw new Error('Expected the checks Event');
    expect(event.automation?.source.supportedObservationTransports).toEqual(['checkpointedPull']);
    const action = PluginActionContributionV2Schema.parse(
      PLUGIN_MANIFEST.contributes.actions?.find(({ id }) => id === event.automation?.source.setupActionRef?.localId),
    );
    const fields = normalizePluginActionInputHintsV2(action.inputHints, action.inputSchema ?? undefined)?.fields;
    expect(fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: 'credentialRef', widget: 'select', connectedAccountOptions: true, required: true }),
      expect.objectContaining({ path: 'repository', widget: 'text', required: true }),
      expect.objectContaining({ path: 'checks.pullRequestNumber', widget: 'integer', required: true }),
      expect.objectContaining({ path: 'checks.headSha', widget: 'text', required: true }),
      expect.objectContaining({ path: 'checks.selection', widget: 'select', required: true }),
    ]));
    expect(fields?.some(({ widget }) => widget === 'json')).toBe(false);
  });

  it('offers the exact Connected Account in the Channels setup form', () => {
    const setup = PLUGIN_MANIFEST.contributes.actions?.find(action => action.id === 'github/prepare-repository');
    const declaration = PluginActionContributionV2Schema.parse(setup);
    expect(declaration.inputHints?.fields).toContainEqual(expect.objectContaining({
      path: 'credentialRef', connectedAccountOptions: true, requireExplicitSelection: true,
    }));
    expect(declaration.connectedAccountPurposeBindings).toContainEqual({
      path: 'credentialRef', purpose: GITHUB_CONNECTED_ACCOUNT_PURPOSE,
    });
  });
  it.each([
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestSubmitReview, {}, true],
    ['github/pull-request/merge', {}, true],
    ['github/pull-request/merge', { intent: 'withoutWaiting' }, true],
    ['github/pull-request/enqueue', {}, false],
    ['github/pull-request/dequeue', {}, false],
    ['github/pull-request/auto-merge-set', { enabled: true }, true],
    ['github/pull-request/auto-merge-set', { enabled: false }, false],
    ['github/dependabot-alert/dismiss', { reason: 'not_used' }, false],
    ['github/dependabot-alert/reopen', {}, false],
    ['github/code-scanning-alert/dismiss', { reason: 'false positive' }, false],
    ['github/code-scanning-alert/reopen', {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.closingReferenceAdd, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.closingReferenceRemove, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.subIssueAdd, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.subIssueRemove, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.subIssueReprioritize, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.blockedByAdd, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.blockedByRemove, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.blockingAdd, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.blockingRemove, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.projectItemAdd, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.projectFieldSet, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.projectFieldClear, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestEdit, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.entryMilestoneSet, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueTypeSet, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.entryLock, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.entryUnlock, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestChangeBase, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestHeadBranchRestore, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issuePin, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueUnpin, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.entrySubscribe, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.entryUnsubscribe, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pendingReviewCreate, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestConvertToDraft, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestThreadResolution, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.commentEdit, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueClose, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueReopen, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueAssigneeAdd, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueAssigneeRemove, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueLabelAdd, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueLabelRemove, {}, false],
    [GITHUB_TRIAGE_ACTION_IDS_V1.edit, {}, false],
    [GITHUB_TRIAGE_ACTION_IDS_V1.transition, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestMarkReady, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestUpdateBranch, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestAddReviewers, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestRemoveReviewers, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.commentCreate, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestRevert, {}, true],
    [GITHUB_TRIAGE_ACTION_IDS_V1.create, {}, false],
    [GITHUB_HOSTING_OPERATION_ACTION_IDS_V1.createPullRequest, {}, false],
    [GITHUB_HOSTING_OPERATION_ACTION_IDS_V1.createRepository, {}, false],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueDelete, {}, true],
    [GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueTransfer, {}, true],
  ] as const)('uses host-proved person confirmation for %s %j', async (id, input, confirms) => {
    const declaration = PLUGIN_MANIFEST.contributes.actions?.find((action) => action.id === id);
    expect(declaration).toBeDefined();
    const action = PluginActionContributionV2Schema.parse(declaration);
    const makeGate = (approvalRequiredByActionSettings?: boolean) => createPluginActionPresentUserGate({ resolve: () => ({
      status: 'resolved' as const, action,
      policy: { qualifiedId: `${PLUGIN_MANIFEST.id}/${id}`, occurrenceId: 'source-occurrence',
        dangerLevel: action.dangerLevel, scopes: action.scopes, surfaces: action.surfaces,
        ...(action.confirmation === undefined ? {} : { confirmation: action.confirmation }),
        ...(action.confirmationWhen === undefined ? {} : { confirmationWhen: action.confirmationWhen }),
        ...(approvalRequiredByActionSettings === undefined ? {} : { approvalRequiredByActionSettings }),
        authorization: { generation: { targetGeneration: '1', desiredGeneration: '1', appliedGeneration: '1' },
          resourceSelections: [], scopedGrants: [], serviceAvailability: [], operatingSystemAuthorization: [] },
      },
    }) });
    const gate = makeGate();
    expect(await gate.admit({ surface: 'ui', invocationSurface: 'ui', invocationAuthority: 'present_user', input }))
      .toMatchObject(confirms ? { status: 'unavailable', code: 'plugin_action_current_intent_unavailable' } : { status: 'admitted' });
    for (const surface of ['agent', 'mcp', 'cli'] as const) {
      expect(await gate.admit({ surface, invocationSurface: surface, input }))
        .toMatchObject({ status: 'unavailable', code: 'plugin_action_current_intent_unavailable' });
    }
    // A UI route alone is not proof that a person is present.
    expect(await gate.admit({ surface: 'ui', invocationSurface: 'ui', input }))
      .toMatchObject({ status: 'unavailable', code: 'plugin_action_current_intent_unavailable' });
    expect(await makeGate(true).admit({ surface: 'ui', invocationSurface: 'ui', invocationAuthority: 'present_user', input }))
      .toMatchObject({ status: 'unavailable', code: 'plugin_action_current_intent_unavailable' });
    expect(await makeGate(false).admit({ surface: 'agent', invocationSurface: 'agent', input }))
      .toMatchObject({ status: 'admitted' });
  });
  it('declares one conforming Triage source contribution with GitHub vocabulary', () => {
    // Declaring the role Actions without their contribution is the loud
    // "registered but never declared" failure this assertion exists to catch.
    expect(() => assertTriageSourceContributionV1(PLUGIN_MANIFEST)).not.toThrow();

    const [contribution] = PLUGIN_MANIFEST.contributes.targetedPluginContributions ?? [];
    const contributionKinds = (contribution?.descriptor as
      | Readonly<{ kinds?: readonly Readonly<{ id: string }>[] }>
      | undefined)?.kinds ?? [];
    expect(contributionKinds.map((kind) => kind.id))
      .toEqual(['pull-request', 'issue', 'dependabot-alert', 'code-scanning-alert']);
    // Flattening another forge's word into GitHub's is the first step toward
    // flattening the rest of its vocabulary.
    expect(JSON.stringify(contribution?.descriptor)).not.toContain('merge-request');
    const contributionSurfaces = contribution?.surfaces as
      | Readonly<{ detail?: Readonly<{ renderer?: string }> }>
      | undefined;
    expect(contributionSurfaces?.detail?.renderer).toBe(GITHUB_TRIAGE_DETAIL_RENDERER_ID_V1);
    expect((PLUGIN_MANIFEST.contributes.ui?.renderers ?? []).map(({ id }) => id))
      .toContain(GITHUB_TRIAGE_DETAIL_RENDERER_ID_V1);
  });

  it('authorizes exact account materialization for every declared Triage operation that needs it', () => {
    const actions = new Map(
      (PLUGIN_MANIFEST.contributes.actions ?? []).map((action) => [action.id, action]),
    );
    for (const id of Object.values(GITHUB_TRIAGE_ACTION_IDS_V1)) {
      // Discovery reads every account choice to learn whether the Machine's login is needed.
      expect(actions.get(id)?.hostAccess).toEqual(['github-api', GITHUB_CONNECTED_ACCOUNT_PURPOSE,
        ...(id === GITHUB_TRIAGE_ACTION_IDS_V1.listInstances ? [SCM_HOSTING_ACCOUNT_CHOICE_PURPOSE_ID] : [])]);
    }
    // Every operation after discovery receives the configured instance, so each
    // names the exact account leaf the host binds and revalidates — `scan` through every arm of its
    // published two-arm input union. `listInstances` carries no account at all,
    // because producing account references is what it performs.
    const expectedAccountBindings = [
      { path: 'instance.binding.account', nativeServicePath: 'instance.binding.service', purpose: GITHUB_CONNECTED_ACCOUNT_PURPOSE },
    ];
    expect(actions.get(GITHUB_TRIAGE_ACTION_IDS_V1.get)?.connectedAccountPurposeBindings)
      .toEqual(expectedAccountBindings);
    expect(actions.get(GITHUB_TRIAGE_ACTION_IDS_V1.scan)?.connectedAccountPurposeBindings)
      .toEqual(expectedAccountBindings);
    expect(actions.get(GITHUB_TRIAGE_ACTION_IDS_V1.listInstances))
      .not.toHaveProperty('connectedAccountPurposeBindings');

    // Preparation remains a source-owned credential reread followed by the one
    // generic SCM local-write Action. It needs the same exact account binding,
    // but its declared Triage role must preserve the local-write danger level.
    const prepare = actions.get('triage/prepare-github-review-workspace');
    expect(prepare?.hostAccess).toEqual(['github-api', GITHUB_CONNECTED_ACCOUNT_PURPOSE]);
    expect(prepare?.connectedAccountPurposeBindings).toEqual(expectedAccountBindings);
    expect(prepare?.dangerLevel).toBe('writesLocal');
    const verify = actions.get('triage/verify-github-review-workspace');
    expect(verify?.connectedAccountPurposeBindings).toEqual(expectedAccountBindings);
    expect(verify?.dangerLevel).toBe('safe');
  });

  it('declares every source-native detail read with the same account authority', () => {
    const actions = new Map(
      (PLUGIN_MANIFEST.contributes.actions ?? []).map((action) => [action.id, action]),
    );
    const declared = Object.values(GITHUB_TRIAGE_DETAIL_ACTION_IDS_V1);
    expect(new Set(declared).size).toBe(declared.length);

    for (const id of declared) {
      const action = actions.get(id);
      if (!action) throw new Error(`the detail read '${id}' must be declared`);
      // A mounted Plugin UI surface has no storage member and no transport, so an
      // Action is the only way this source's detail body reaches GitHub at all —
      // and it materializes the exact configured account through the same seam
      // every other Triage read uses.
      expect(action.hostAccess).toEqual(['github-api', GITHUB_CONNECTED_ACCOUNT_PURPOSE]);
      expect(action.connectedAccountPurposeBindings).toEqual([
        { path: 'instance.binding.account', nativeServicePath: 'instance.binding.service', purpose: GITHUB_CONNECTED_ACCOUNT_PURPOSE },
      ]);
      expect(action.dangerLevel).toBe('safe');
      // They carry no Triage operation role: the aggregate never invokes them.
      // Native reads also reach agent-facing Actions; direct plugin code is
      // still refused and no generic host PR-management vocabulary is added.
      expect(action.surfaces).toEqual(['ui', 'agent', 'mcp', 'cli', 'plugin']);
      // The explicit empty list is the canonical mounted-only placement
      // decision: global placement discovery reads no destination from it.
      expect(action.placementBindings).toEqual([]);
      expect(() => PluginActionContributionV2Schema.parse(action)).not.toThrow();
    }

    const roleBound = JSON.stringify(
      PLUGIN_MANIFEST.contributes.targetedPluginContributions,
    );
    for (const id of declared) {
      expect(roleBound).not.toContain(id);
    }
  });

  it('declares the exact mounted-only placement for its contextual UI Actions', () => {
    const actions = new Map(
      (PLUGIN_MANIFEST.contributes.actions ?? []).map((action) => [action.id, action]),
    );

    // Reads and writes retain their contextual UI/Protocol entry points.
    // The explicit empty list withdraws them from
    // global placement discovery without disabling any invocation surface.
    const mountedOnly = [
      ...Object.values(GITHUB_HOSTING_OPERATION_ACTION_IDS_V1),
      GITHUB_TRIAGE_ACTION_IDS_V1.listInstances,
      GITHUB_TRIAGE_ACTION_IDS_V1.listCreationPlaces,
      GITHUB_TRIAGE_ACTION_IDS_V1.get,
      GITHUB_TRIAGE_ACTION_IDS_V1.readPullRequestStatus,
      GITHUB_TRIAGE_ACTION_IDS_V1.linkSession, githubNativeActionId(GITHUB_TRIAGE_ACTION_IDS_V1.linkSession),
      GITHUB_TRIAGE_ACTION_IDS_V1.readSessionLinks,
      GITHUB_TRIAGE_ACTION_IDS_V1.readFixPullRequests,
      ...Object.values(GITHUB_TRIAGE_DETAIL_ACTION_IDS_V1),
      ...Object.values(GITHUB_FILE_VIEWED_ACTION_IDS_V1),
      GITHUB_TRIAGE_ACTION_IDS_V1.create,
      GITHUB_TRIAGE_ACTION_IDS_V1.edit,
      GITHUB_TRIAGE_ACTION_IDS_V1.transition,
      ...Object.values(GITHUB_CI_ACTION_IDS_V1),
      GITHUB_CI_MOUNTED_ACTION_ID_V1,
      ...Object.values(LOCAL_ACT_ACTION_IDS),
      ...Object.values(GITHUB_RELEASE_ACTION_IDS_V1),
      GITHUB_RELEASE_MOUNTED_ACTION_ID_V1,
      GITHUB_OVERVIEW_TARGET_ACTION_ID,
      GITHUB_PROJECT_READINESS_ACTION_ID_V1,
      GITHUB_REPOSITORY_DIRECTORY_ACTION_ID_V1,
      GITHUB_DEPLOYMENT_REVIEW_TARGET_ACTION_ID,
      githubNativeActionId(GITHUB_DEPLOYMENT_REVIEW_TARGET_ACTION_ID),
      GITHUB_DEPLOYMENT_MONITORING_OPEN_ACTION_ID,
      // Plan 07's exact selected-alert/detail reads, not global commands.
      GITHUB_SECURITY_ALERT_ACTION_IDS_V1.read,
      GITHUB_SECURITY_ALERT_ACTION_IDS_V1.listLocations,
      GITHUB_SECURITY_ALERT_ACTION_IDS_V1.readLocation,
      GITHUB_SECURITY_ALERT_ACTION_IDS_V1.readFixPullRequest,
      // The selected-resource resolver behind deep links, opened from context only.
      GITHUB_TRIAGE_ACTION_IDS_V1.resolveResource,
      // Each read's Machine-native companion is a plugin-internal execution target
      // (surfaces: ['plugin']), never a globally placed command.
      ...Object.keys(GITHUB_NATIVE_READ_ACTIONS),
      ...githubAccountHttpIds.map(githubNativeActionId),
      ...Object.values(GITHUB_CI_ACTION_IDS_V1).filter(id => id !== GITHUB_CI_ACTION_IDS_V1.downloadArtifact
        && id !== GITHUB_CI_ACTION_IDS_V1.downloadJobLog).map(githubNativeActionId),
      ...Object.values(GITHUB_RELEASE_ACTION_IDS_V1).filter(id => id !== GITHUB_RELEASE_ACTION_IDS_V1.downloadAsset).map(githubNativeActionId),
      GITHUB_CHECKS_SETUP_ACTION_ID, GITHUB_AUTOMATION_REPOSITORY_SETUP_ACTION_ID, GITHUB_DEPLOYMENT_REVIEW_SETUP_ACTION_ID,
      ...Object.keys(GITHUB_STAR_ACTIONS_V1),
    ];
    for (const id of mountedOnly) {
      expect(actions.get(id)?.placementBindings, id).toEqual([]);
    }
    expect(
      (PLUGIN_MANIFEST.contributes.actions ?? [])
        .filter((action) => Array.isArray(action.placementBindings)
          && action.placementBindings.length === 0)
        .map((action) => action.id)
        .sort(),
    ).toEqual([...mountedOnly].sort());
  });

  it('binds the scan account leaf under a declaration that can actually fail', () => {
    const actions = new Map(
      (PLUGIN_MANIFEST.contributes.actions ?? []).map((action) => [action.id, action]),
    );
    const scan = actions.get(GITHUB_TRIAGE_ACTION_IDS_V1.scan);
    const get = actions.get(GITHUB_TRIAGE_ACTION_IDS_V1.get);
    const listInstances = actions.get(GITHUB_TRIAGE_ACTION_IDS_V1.listInstances);
    if (!scan || !get || !listInstances) {
      throw new Error('The three Triage reads must be declared before their bindings can be judged.');
    }
    const scanIndex = (PLUGIN_MANIFEST.contributes.actions ?? []).findIndex((action) => action.id === scan.id);

    const ingestWithScan = (replacement: typeof scan) => ingestPluginManifestV2({
      ...PLUGIN_MANIFEST,
      contributes: {
        ...PLUGIN_MANIFEST.contributes,
        actions: (PLUGIN_MANIFEST.contributes.actions ?? []).map((action) => (
          action.id === scan.id ? replacement : action
        )),
      },
    });

    // The canonical whole-manifest admission owner accepts the published union
    // only because every arm carries an exact account or native service selection.
    expect(ingestWithScan(scan)).toMatchObject({ ok: true });

    // A binding that cannot fail proves nothing, so the same declaration is
    // re-checked against a union whose second arm — `listInstances`' own published
    // input — never reaches the bound path. Only arm coverage differs: the leaf
    // shape in the reachable arm is the exact one the accepted declaration uses.
    expect(ingestWithScan({
      ...scan,
      inputSchema: { anyOf: [get.inputSchema ?? {}, listInstances.inputSchema ?? {}] },
    })).toMatchObject({
      ok: false,
      diagnostics: expect.arrayContaining([expect.objectContaining({
        code: 'plugin_manifest_invalid',
        path: ['contributes', 'actions', scanIndex, 'connectedAccountPurposeBindings', 0, 'path'],
      })]),
    });

    // And a leaf only the initial page arm declares is rejected for the same reason.
    expect(ingestWithScan({
      ...scan,
      connectedAccountPurposeBindings: [
        { path: 'page.limit', purpose: GITHUB_CONNECTED_ACCOUNT_PURPOSE },
      ],
    })).toMatchObject({
      ok: false,
      diagnostics: expect.arrayContaining([expect.objectContaining({
        code: 'plugin_manifest_invalid',
        path: ['contributes', 'actions', scanIndex, 'connectedAccountPurposeBindings', 0, 'path'],
      })]),
    });
  });

  it('declares native and role-bound task mutations with centrally approved automation surfaces', () => {
    const actions = new Map(
      (PLUGIN_MANIFEST.contributes.actions ?? []).map((action) => [action.id, action]),
    );
    const taskRoles = new Set<string>([
      GITHUB_TRIAGE_ACTION_IDS_V1.create,
      GITHUB_TRIAGE_ACTION_IDS_V1.edit,
      GITHUB_TRIAGE_ACTION_IDS_V1.transition,
    ]);
    const declared = [...Object.values(GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1), ...taskRoles];
    expect(new Set(Object.values(GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1)).size)
      .toBe(Object.values(GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1).length);

    for (const id of declared) {
      const action = actions.get(id);
      if (!action) throw new Error(`the mutation '${id}' must be declared`);

      // Every native write reaches the shared approval owner on agent/MCP/CLI ingress.
      expect(action.surfaces).toEqual(taskRoles.has(id)
        ? ['plugin', 'ui', 'agent', 'mcp', 'cli'] : ['ui', 'agent', 'mcp', 'cli', 'plugin']);
      // The one placement is the details panel the write lives in; global
      // placement discovery is offered no other destination.
      expect(action.placementBindings).toEqual(taskRoles.has(id) ? [] : ['detailsPanel']);
      expect(action.dangerLevel).not.toBe('safe');
      // Non-safe + a non-`plugin` surface is exactly the condition the manifest
      // grammar uses to require host confirmation presentation.
      expect(action.confirmation).toBeDefined();
      // Every write declares the network resource AND the connected-account
      // resource, and rebinds the exact account the configured instance names.
      expect(action.hostAccess).toEqual(['github-api', GITHUB_CONNECTED_ACCOUNT_PURPOSE]);
      expect(action.connectedAccountPurposeBindings).toEqual([
        { path: 'instance.binding.account', nativeServicePath: 'instance.binding.service', purpose: GITHUB_CONNECTED_ACCOUNT_PURPOSE,
          ...(id === GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestPreviewStatus ? { alternativePaths: ['sourceConfig.credentialRef'] } : {}),
        },
      ]);
      expect(() => PluginActionContributionV2Schema.parse(action)).not.toThrow();
    }

    expect(actions.get(GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestMerge)?.dangerLevel)
      .toBe('destructive');
    expect(actions.get(GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestClose)?.dangerLevel)
      .toBe('writesRemote');
    expect(actions.get(GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestReopen)?.dangerLevel)
      .toBe('writesRemote');
    // Draft -> ready and a reviewer request are `externalSideEffect` because the
    // effect users feel IS the notification fan-out, not the state field.
    expect(actions.get(GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestMarkReady)?.dangerLevel)
      .toBe('externalSideEffect');
    expect(actions.get(GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestAddReviewers)?.dangerLevel)
      .toBe('externalSideEffect');
    expect(actions.get(GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestSubmitReview)?.dangerLevel)
      .toBe('externalSideEffect');
    expect(actions.get(GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestUpdateBranch)?.dangerLevel)
      .toBe('writesRemote');
    expect(actions.get(GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestRemoveReviewers)?.dangerLevel)
      .toBe('writesRemote');
    // Every issue write moves remote state and summons nobody. None is
    // `destructive`: an issue transition and an exact delta are both reversible
    // through the Action that undoes them.
    for (const id of [
      GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueClose,
      GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueReopen,
      GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueAssigneeAdd,
      GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueAssigneeRemove,
      GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueLabelAdd,
      GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueLabelRemove,
    ]) expect(actions.get(id)?.dangerLevel, id).toBe('writesRemote');

    // Task roles reach exactly the same named Actions. Existing native writes
    // remain source-owned detail operations outside those roles.
    const roleBound = JSON.stringify(PLUGIN_MANIFEST.contributes.targetedPluginContributions?.map(contribution => contribution.operations));
    for (const id of declared) {
      if (taskRoles.has(id)) expect(roleBound).toContain(id);
      else expect(roleBound).not.toContain(id);
    }

    // Plan 07 extends the same selected-entry detail actions to findings.
    const alertMutations = [
      GITHUB_SECURITY_ALERT_ACTION_IDS_V1.dismissDependabot,
      GITHUB_SECURITY_ALERT_ACTION_IDS_V1.reopenDependabot,
      GITHUB_SECURITY_ALERT_ACTION_IDS_V1.dismissCodeScanning,
      GITHUB_SECURITY_ALERT_ACTION_IDS_V1.reopenCodeScanning,
    ];
    for (const id of alertMutations) {
      expect(actions.get(id)?.placementBindings, id).toEqual(['detailsPanel']);
    }
    // Keep the full inventory exact so an accidental global/detail placement fails.
    expect(
      (PLUGIN_MANIFEST.contributes.actions ?? [])
        .filter((action) => Array.isArray(action.placementBindings)
          && action.placementBindings.includes('detailsPanel'))
        .map((action) => action.id)
        .sort(),
    ).toEqual([...declared.filter((id) => !taskRoles.has(id)), ...alertMutations].sort());
  });

  it.each(['agent', 'mcp', 'cli'] as const)('admits discovery and detail reads but requires current intent for a %s issue write', async (surface) => {
    // Feed the real admission owner its parsed declaration, not the author DSL's broad record type.
    const actions = new Map((PLUGIN_MANIFEST.contributes.actions ?? [])
      .map((action) => [action.id, PluginActionContributionV2Schema.parse(action)]));
    const read = actions.get(GITHUB_TRIAGE_DETAIL_ACTION_IDS_V1.listTimeline);
    const write = actions.get(GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.issueClose);
    const discovery = actions.get(GITHUB_TRIAGE_ACTION_IDS_V1.listInstances);
    if (!read || !write || !discovery) throw new Error('Discovery, native read and issue write must be declared');
    const gateFor = (action: typeof read, approved = false) => createPluginActionPresentUserGate({
      resolve: () => ({
        status: 'resolved' as const,
        action,
        policy: {
          qualifiedId: `${PLUGIN_MANIFEST.id}/${action.id}`,
          occurrenceId: 'source-occurrence',
          dangerLevel: action.dangerLevel,
          scopes: action.scopes,
          surfaces: action.surfaces,
          ...(action.confirmation === undefined ? {} : { confirmation: action.confirmation }),
          authorization: {
            generation: { targetGeneration: '1', desiredGeneration: '1', appliedGeneration: '1' },
            resourceSelections: [], scopedGrants: [], serviceAvailability: [], operatingSystemAuthorization: [],
          },
        },
      }),
      ...(approved ? { requestCurrentIntent: async ({ fingerprint }: { fingerprint: string }) => ({ status: 'approved' as const, fingerprint }) } : {}),
    });
    const invocation = { surface, invocationSurface: surface, input: {} };
    await expect(gateFor(discovery).admit(invocation)).resolves.toMatchObject({ status: 'admitted', action: discovery });
    await expect(gateFor(read).admit(invocation)).resolves.toMatchObject({ status: 'admitted', action: read });
    await expect(gateFor(write).admit(invocation)).resolves.toMatchObject({
      status: 'unavailable', code: 'plugin_action_current_intent_unavailable',
    });
    await expect(gateFor(write, true).admit(invocation)).resolves.toMatchObject({ status: 'admitted', action: write });
  });

  it('admits exactly the verbs the declared Actions consume on the one github-api grant', () => {
    const grants = (PLUGIN_MANIFEST.hostAccess?.required ?? [])
      .filter((request) => request.id === 'github-api');
    // One grant, widened in place. A second network scope for writes would be the
    // split-brain this assertion exists to prevent.
    expect(grants).toHaveLength(1);
    const scope = grants[0]?.scope as { methods?: readonly string[] } | undefined;
    // PUT is merge and update-branch; PATCH is close/reopen; POST is the reviewer
    // request; DELETE is the reviewer withdrawal, which is the ONLY declared
    // Action that consumes it. No verb is granted "for symmetry".
    expect([...(scope?.methods ?? [])].sort())
      .toEqual(['DELETE', 'GET', 'PATCH', 'POST', 'PUT']);
  });

  it('declares and packages the official GitHub brand mark through the generic Resource owner', async () => {
    expect(PLUGIN_MANIFEST.brand).toEqual({ iconResourceId: GITHUB_BRAND_RESOURCE_ID, monochrome: true });
    expect(PLUGIN_MANIFEST.contributes.resources?.filter(({ id }) => id === GITHUB_BRAND_RESOURCE_ID)).toEqual([{
      id: GITHUB_BRAND_RESOURCE_ID,
      kind: 'asset',
      path: 'assets/brand.png',
      contentType: 'image/png',
    }]);

    const asset = readFileSync(new URL('../assets/brand.png', import.meta.url));
    expect([...asset.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(asset.readUInt32BE(16)).toBe(384);
    expect(asset.readUInt32BE(20)).toBe(384);
    expect(asset.byteLength).toBeLessThanOrEqual(256 * 1024);
    expect(createHash('sha256').update(asset).digest('hex')).toBe(GITHUB_BRAND_ASSET_PROVENANCE.sha256);

    const packedAsset = await readPackedGitHubBrandAsset();
    expect(packedAsset).toEqual(asset);
  }, PACKED_BRAND_ASSET_TEST_TIMEOUT_MS);
});
