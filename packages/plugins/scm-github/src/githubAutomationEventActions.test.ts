import { PluginEventContributionV1Schema } from '@happier-dev/protocol';
import { createPluginHttpFixture } from '@happier-dev/plugin-sdk/testing';
import { compilePluginJsonSchema } from '@happier-dev/protocol/plugins/actions/json-schema-validation';
import { describe, expect, it, vi } from 'vitest';
import { PluginError, type PluginInvocationContext } from '@happier-dev/plugin-sdk';
import type { PluginActionInputById, PluginActionResultById } from '@happier-dev/plugin-sdk/actions';
import { AutomationEventAdmitInputV1Schema } from '@happier-dev/protocol/automations/automationActionSpecsV1';
import { GithubChecksNowResultV1Schema, isGithubChecksEventV1 } from '@happier-dev/protocol/automations/event-setup-result';
import {
  createGithubAutomationEventCheckpointRowId,
  createGithubAutomationEventCheckpointRowV1,
} from './observations/githubAutomationEventCheckpoint.js';
import {
  GITHUB_EVENT_SETUP_ACTIONS_V1,
  PluginEventAutomationSetupResultV1Schema,
} from '@happier-dev/plugin-sdk/events';

import {
  checkGithubPullRequestChecksNow,
  resetGithubRepositoryEventHistoryGap,
  setupGithubRepositoryEventSource,
  setupGithubPullRequestChecksSource,
  setupGithubDeploymentReviewEventSource,
} from './githubAutomationEventActions.js';
import {
  GITHUB_AUTOMATION_REPOSITORY_SETUP_ACTION_ID,
  GITHUB_CONNECTED_ACCOUNT_PURPOSE,
  GITHUB_PLUGIN_ID,
} from './observations/githubProviderContracts.js';
import { GITHUB_AUTOMATION_EVENT_LOCAL_IDS } from './githubAutomationEvents.js';
import { PLUGIN_MANIFEST } from './manifest.js';
import { parseGithubAutomationRepositoryEventSourceConfig } from './observations/githubAutomationEventObserver.js';

const GITHUB_ACCOUNT = {
  service: {
    pluginId: 'happier.scm.forge.github',
    localId: 'github-account',
  },
  accountId: 'account-github-primary',
} as const;
const TEAM_SELECTION = {
  teamId: 'fixture-team', selection: { source: 'team_resource', resourceId: 'fixture-resource', deliveryMode: 'brokered' },
} as const;

function jsonResponse(value: unknown, status = 200) {
  return {
    status,
    headers: {},
    body: new TextEncoder().encode(JSON.stringify(value)),
  };
}

function automationContext(params: Readonly<{
  connectedAccounts: Readonly<{ materialize: ReturnType<typeof vi.fn>; getBinding?: ReturnType<typeof vi.fn> }>;
  http: Readonly<{ request: NonNullable<Parameters<typeof createPluginHttpFixture>[0]>['request'] }>;
  signal?: AbortSignal;
}>): PluginInvocationContext {
  return {
    plugin: { id: 'happier.scm.forge.github', version: '0.0.0' },
    contribution: {
      id: 'automation/setup-repository-event-v1',
      qualifiedId: 'happier.scm.forge.github/actions/automation/setup-repository-event-v1',
    },
    surface: 'plugin',
    invokedAtMs: 1_760_000_700_000,
    signal: params.signal ?? new AbortController().signal,
    // Boundary fixture intentionally supplies only the Action services exercised here.
    services: {
      connectedAccounts: params.connectedAccounts,
      http: createPluginHttpFixture({ request: params.http.request }),
    } as unknown as PluginInvocationContext['services'],
  };
}

describe('GitHub Automation Event source setup', () => {
  it('lets the Workflow editor invoke the completed-check Event’s declared setup Action', () => {
    const event = PluginEventContributionV1Schema.parse(
      PLUGIN_MANIFEST.contributes.events?.find(({ id }) => id === GITHUB_AUTOMATION_EVENT_LOCAL_IDS.checksCompleted),
    );
    if (event.kind !== 'event') throw new Error('Expected the completed-check Event');
    const setup = event.automation?.source.setupActionRef;
    expect(setup?.pluginId).toBe(PLUGIN_MANIFEST.id);
    const action = PLUGIN_MANIFEST.contributes.actions?.find(({ id }) => id === setup?.localId);
    expect(action?.surfaces).toContain('ui');
  });

  it('admits exact Team and personal refs in the repository setup declaration', () => {
    const action = PLUGIN_MANIFEST.contributes.actions?.find(action => action.id === GITHUB_AUTOMATION_REPOSITORY_SETUP_ACTION_ID);
    if (!action?.inputSchema) throw new Error('GitHub repository setup has no input schema');
    const validate = compilePluginJsonSchema(action.inputSchema);
    expect(validate({ repository: 'acme/widgets', credentialRef: GITHUB_ACCOUNT })).toBe(true);
    expect(validate({ repository: 'acme/widgets', credentialRef: TEAM_SELECTION })).toBe(true);
    expect(validate({ repository: 'acme/widgets', credentialRef: { teamId: TEAM_SELECTION.teamId } })).toBe(false);
  });

  it('uses the admitted account for setup and retains the selected Team resource in the observer definition', async () => {
    const connectedAccounts = {
      getBinding: vi.fn(async () => ({ account: GITHUB_ACCOUNT })),
      materialize: vi.fn(async () => ({ kind: 'httpHeaders' as const, headers: { Authorization: 'Bearer test-fixture' } })),
    };
    const http = { request: vi.fn(async () => jsonResponse({ id: 77, name: 'widgets', full_name: 'acme/widgets', owner: { login: 'acme' } })) };
    const setup = await setupGithubRepositoryEventSource({ repository: 'acme/widgets', credentialRef: TEAM_SELECTION },
      automationContext({ connectedAccounts, http }));
    expect(parseGithubAutomationRepositoryEventSourceConfig(setup.sourceConfig)).toMatchObject({
      credentialRef: TEAM_SELECTION, repository: { repositoryId: '77' },
    });
    expect(connectedAccounts.materialize).toHaveBeenCalledWith(GITHUB_CONNECTED_ACCOUNT_PURPOSE, expect.anything(),
      expect.objectContaining({ expectedAccount: GITHUB_ACCOUNT }));
  });

  it.each([[true, false], [false, undefined], [undefined, undefined]])('says that only invited people write when private is %s', async (isPrivate, expected) => {
    const connectedAccounts = { getBinding: vi.fn(async () => ({ account: GITHUB_ACCOUNT })),
      materialize: vi.fn(async () => ({ kind: 'httpHeaders' as const, headers: { Authorization: 'Bearer selected' } })) };
    const http = { request: vi.fn(async () => jsonResponse({ id: 77, name: 'widgets', full_name: 'acme/widgets', owner: { login: 'acme' }, private: isPrivate })) };
    const result = await setupGithubRepositoryEventSource({ repository: 'acme/widgets' }, automationContext({ connectedAccounts, http }));
    expect(result.strangersCanWrite).toBe(expected);
  });

  it('names the events whose text anybody can write in a public repository', () => {
    const open = PLUGIN_MANIFEST.contributes.events?.map(event => PluginEventContributionV1Schema.parse(event))
      .flatMap(event => event.kind === 'event' && event.automation?.source.strangersCanWrite ? [event.id] : []);
    expect(open?.sort()).toEqual([GITHUB_AUTOMATION_EVENT_LOCAL_IDS.issueLabeled, GITHUB_AUTOMATION_EVENT_LOCAL_IDS.issueOpened,
      GITHUB_AUTOMATION_EVENT_LOCAL_IDS.pullRequestLifecycle, GITHUB_AUTOMATION_EVENT_LOCAL_IDS.pullRequestOpened].sort());
  });

  it('uses exactly the selected purpose binding when repository-only enrollment omits the account', async () => {
    const connectedAccounts = { getBinding: vi.fn(async () => ({ account: GITHUB_ACCOUNT })),
      materialize: vi.fn(async () => ({ kind: 'httpHeaders' as const, headers: { Authorization: 'Bearer selected' } })) };
    const http = { request: vi.fn(async () => jsonResponse({ id: 77, name: 'widgets', full_name: 'acme/widgets', owner: { login: 'acme' } })) };
    const result = await setupGithubRepositoryEventSource({ repository: 'acme/widgets' }, automationContext({ connectedAccounts, http }));
    expect(result.sourceConfig).toMatchObject({ credentialRef: GITHUB_ACCOUNT, repository: { repositoryId: '77' } });
    expect(connectedAccounts.getBinding).toHaveBeenCalledWith(GITHUB_CONNECTED_ACCOUNT_PURPOSE, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(connectedAccounts.materialize).toHaveBeenCalledWith(GITHUB_CONNECTED_ACCOUNT_PURPOSE, expect.anything(), expect.objectContaining({ expectedAccount: GITHUB_ACCOUNT }));
  });
  it('refuses repository-only enrollment without a selected account before acquisition', async () => {
    const connectedAccounts = { getBinding: vi.fn(async () => null), materialize: vi.fn() };
    const http = { request: vi.fn() };
    await expect(setupGithubRepositoryEventSource({ repository: 'acme/widgets' }, automationContext({ connectedAccounts, http })))
      .rejects.toMatchObject({ code: 'github_setup_credential_invalid' });
    expect(connectedAccounts.materialize).not.toHaveBeenCalled();
    expect(http.request).not.toHaveBeenCalled();
  });
  it('enrolls the selected Machine native login without fabricating an Account or execution recipe', async () => {
    const service = { pluginId: GITHUB_PLUGIN_ID, localId: 'github-account' };
    const materialize = vi.fn(async () => ({ kind: 'httpHeaders' as const, headers: { Authorization: 'Bearer native-login' } }));
    const http = { request: vi.fn(async () => jsonResponse({ id: 77, name: 'widgets', full_name: 'acme/widgets', owner: { login: 'acme' } })) };
    const base = automationContext({ connectedAccounts: { materialize }, http });
    const context = { ...base, services: { ...base.services, connectedAccounts: { ...base.services.connectedAccounts, getBinding: async () => null },
      actions: { ...base.services.actions, getCurrentExecutionRouting: async () => ({ serverIdentityId: 'home-1', machineId: 'native-machine', pluginId: GITHUB_PLUGIN_ID }) } } };
    const result = await setupGithubDeploymentReviewEventSource({ repository: 'acme/widgets', nativeService: service }, context);
    expect(result).toMatchObject({ observationOnly: { kind: 'observationOnly' }, webhookDelivery: 'automatic',
      sourceConfig: { credentialRef: null, deploymentReview: { monitoringMachineId: 'native-machine' } } });
    expect(materialize).toHaveBeenCalledWith(GITHUB_CONNECTED_ACCOUNT_PURPOSE, expect.anything(), expect.objectContaining({ nativeService: service }));
  });
  it('retains enrollment delivery preferences through the selected-Machine setup', async () => {
    const connectedAccounts = { materialize: vi.fn(async () => ({ kind: 'httpHeaders' as const, headers: { Authorization: 'Bearer selected-account' } })) };
    const http = { request: vi.fn(async () => jsonResponse({ id: 77, name: 'widgets', full_name: 'acme/widgets', owner: { login: 'acme' } })) };
    const base = automationContext({ connectedAccounts, http });
    const context = { ...base, services: { ...base.services, actions: { ...base.services.actions,
      getCurrentExecutionRouting: async () => ({ serverIdentityId: 'home-1', machineId: 'selected-watcher', pluginId: GITHUB_PLUGIN_ID }),
    } } };
    const selection = { monitoringMachineId: 'selected-watcher', deliveryMode: 'polling', pollingIntervalMs: 150000 };
    const result = await setupGithubDeploymentReviewEventSource({ repository: 'acme/widgets', credentialRef: GITHUB_ACCOUNT,
      deploymentReview: selection }, context);
    expect(result.sourceConfig).toMatchObject({ deploymentReview: selection });
    expect(http.request).toHaveBeenCalledTimes(1);
  });

  it('keeps deployment setup at the monitoring Machine and sends only the Team repository lookup to its child Action', async () => {
    const connectedAccounts = { materialize: vi.fn(), getBinding: vi.fn() };
    const http = { request: vi.fn() };
    const base = automationContext({ connectedAccounts, http });
    const execute = vi.fn(async () => ({ v: 1, sourceInstanceId: 'github:repository:77', sourceContractVersion: 1,
      displayLabel: 'acme/widgets', sourceConfig: { v: 1, credentialRef: TEAM_SELECTION,
        repository: { v: 1, repositoryId: '77', owner: 'acme', name: 'widgets', nameWithOwner: 'acme/widgets' } } }));
    const context = { ...base, services: { ...base.services, actions: { ...base.services.actions, execute,
      getCurrentExecutionRouting: async () => ({ serverIdentityId: 'home-1', machineId: 'monitoring-machine', pluginId: GITHUB_PLUGIN_ID }),
    } } };
    const result = await setupGithubDeploymentReviewEventSource({ repository: 'acme/widgets', credentialRef: TEAM_SELECTION }, context);
    expect(result.sourceConfig).toMatchObject({ credentialRef: TEAM_SELECTION, deploymentReview: { monitoringMachineId: 'monitoring-machine' } });
    expect(execute).toHaveBeenCalledExactlyOnceWith({ pluginId: GITHUB_PLUGIN_ID, localId: GITHUB_AUTOMATION_REPOSITORY_SETUP_ACTION_ID },
      { repository: 'acme/widgets', credentialRef: TEAM_SELECTION }, expect.objectContaining({ signal: context.signal }));
    expect(connectedAccounts.materialize).not.toHaveBeenCalled();
    expect(http.request).not.toHaveBeenCalled();
  });
  it('derives deployment monitoring placement only from the current explicitly selected setup executor', async () => {
    const connectedAccounts = { materialize: vi.fn(async () => ({ kind: 'httpHeaders' as const, headers: { Authorization: 'Bearer selected-account' } })) };
    const http = { request: vi.fn(async () => jsonResponse({ id: 77, name: 'widgets', full_name: 'acme/widgets', owner: { login: 'acme' } })) };
    const base = automationContext({ connectedAccounts, http });
    const context = { ...base, services: { ...base.services, actions: { ...base.services.actions,
      getCurrentExecutionRouting: async () => ({ serverIdentityId: 'home-1', machineId: 'selected-watcher', pluginId: GITHUB_PLUGIN_ID }),
    } } };
    const result = await setupGithubDeploymentReviewEventSource({ repository: 'acme/widgets', credentialRef: GITHUB_ACCOUNT }, context);
    expect(result).toMatchObject({ sourceConfig: { credentialRef: GITHUB_ACCOUNT,
      deploymentReview: { monitoringMachineId: 'selected-watcher' } } });
    expect(http.request).toHaveBeenCalledTimes(1);
  });

  it.each([null, { serverIdentityId: 'home-1', machineId: 'retired-machine', pluginId: 'other.plugin' }])(
    'refuses unavailable setup placement before account materialization: %j', async routing => {
      const connectedAccounts = { materialize: vi.fn() };
      const http = { request: vi.fn() };
      const base = automationContext({ connectedAccounts, http });
      const context = { ...base, services: { ...base.services, actions: { ...base.services.actions,
        getCurrentExecutionRouting: async () => routing,
      } } };
      await expect(setupGithubDeploymentReviewEventSource({ repository: 'acme/widgets', credentialRef: GITHUB_ACCOUNT }, context))
        .rejects.toMatchObject({ code: 'github_deployment_monitoring_placement_unavailable' });
      expect(connectedAccounts.materialize).not.toHaveBeenCalled();
      expect(http.request).not.toHaveBeenCalled();
    });

  it('refuses an explicit monitoring Machine that differs from the selected setup executor', async () => {
    const connectedAccounts = { materialize: vi.fn() };
    const http = { request: vi.fn() };
    const base = automationContext({ connectedAccounts, http });
    const context = { ...base, services: { ...base.services, actions: { ...base.services.actions,
      getCurrentExecutionRouting: async () => ({ serverIdentityId: 'home-1', machineId: 'selected-watcher', pluginId: GITHUB_PLUGIN_ID }),
    } } };
    await expect(setupGithubDeploymentReviewEventSource({ repository: 'acme/widgets', credentialRef: GITHUB_ACCOUNT,
      deploymentReview: { monitoringMachineId: 'other-machine' } }, context))
      .rejects.toMatchObject({ code: 'github_deployment_monitoring_placement_unavailable' });
    expect(http.request).not.toHaveBeenCalled();
    expect(connectedAccounts.materialize).not.toHaveBeenCalled();
  });

  it('does not return enrollment facts when the selected watcher retires during repository resolution', async () => {
    const connectedAccounts = { materialize: vi.fn(async () => ({ kind: 'httpHeaders' as const, headers: { Authorization: 'Bearer selected-account' } })) };
    let current = true;
    const http = { request: vi.fn(async () => {
      current = false;
      return jsonResponse({ id: 77, name: 'widgets', full_name: 'acme/widgets', owner: { login: 'acme' } });
    }) };
    const base = automationContext({ connectedAccounts, http });
    const context = { ...base, services: { ...base.services, actions: { ...base.services.actions,
      getCurrentExecutionRouting: async () => current
        ? { serverIdentityId: 'home-1', machineId: 'selected-watcher', pluginId: GITHUB_PLUGIN_ID } : null,
    } } };
    await expect(setupGithubDeploymentReviewEventSource({ repository: 'acme/widgets', credentialRef: GITHUB_ACCOUNT }, context))
      .rejects.toMatchObject({ code: 'github_deployment_monitoring_placement_unavailable' });
    expect(http.request).toHaveBeenCalledTimes(1);
  });
  it('retains explicit deployment monitoring placement through the existing source setup without starting observation', async () => {
    const connectedAccounts = { materialize: vi.fn(async () => ({ kind: 'httpHeaders' as const, headers: { Authorization: 'Bearer selected-account' } })) };
    const http = { request: vi.fn(async (_request: Readonly<{ url: string }>) => jsonResponse({ id: 77, name: 'widgets', full_name: 'acme/widgets', owner: { login: 'acme' } })) };
    const result = await setupGithubRepositoryEventSource({
      credentialRef: GITHUB_ACCOUNT,
      repository: 'acme/widgets',
      deploymentReview: { monitoringMachineId: 'machine-1' },
    }, automationContext({ connectedAccounts, http }));
    expect(PluginEventAutomationSetupResultV1Schema.parse(result)).toMatchObject({
      sourceInstanceId: 'github:repository:77:deployment-review',
      sourceConfig: { deploymentReview: { monitoringMachineId: 'machine-1' } },
    });
    // Enrollment preparation resolves only this repository. The definition
    // writer acknowledges placement before the observer may read waiting runs.
    expect(http.request).toHaveBeenCalledTimes(1);
    expect(http.request.mock.calls[0]?.[0]).toMatchObject({ url: 'https://api.github.com/repos/acme/widgets' });
  });

  it.each([null, {}, { monitoringMachineId: '' }, { monitoringMachineId: 'machine-1', failover: true },
    // Endpoint identity belongs to the canonical observation transport, not a second private input.
    { monitoringMachineId: 'machine-1', webhookEndpointId: 'wh_ep_AAECAwQFBgcICQoLDA0ODw' },
  ])('rejects malformed deployment monitoring before materialization or HTTP: %j', async (deploymentReview) => {
    const connectedAccounts = { materialize: vi.fn(async () => ({ kind: 'httpHeaders' as const,
      headers: { Authorization: 'Bearer selected-account' } })) };
    const http = { request: vi.fn(async () => jsonResponse({ id: 77, name: 'widgets', full_name: 'acme/widgets', owner: { login: 'acme' } })) };
    await expect(setupGithubRepositoryEventSource({ credentialRef: GITHUB_ACCOUNT, repository: 'acme/widgets', deploymentReview },
      automationContext({ connectedAccounts, http }))).rejects.toMatchObject({ code: 'github_setup_input_invalid' });
    expect(connectedAccounts.materialize).not.toHaveBeenCalled();
    expect(http.request).not.toHaveBeenCalled();
  });

  it.each(['repository', 'checks'] as const)('resolves the %s source through the exact selected account without returning materialized credentials', async (kind) => {
    const connectedAccounts = {
      materialize: vi.fn(async () => ({
        kind: 'httpHeaders' as const,
        headers: { Authorization: 'Bearer exact-account-token' },
      })),
    };
    const http = {
      request: vi.fn(async (request: Readonly<{ url: string }>) => {
        expect(request.url).toBe('https://api.github.com/repos/acme/widgets');
        return jsonResponse({
          id: 77,
          name: 'widgets',
          full_name: 'acme/widgets',
          owner: { login: 'acme' },
        });
      }),
    };

    const checks = { pullRequestNumber: 7, headSha: 'a'.repeat(40), selection: 'required' };
    const setup = kind === 'checks' ? setupGithubPullRequestChecksSource : setupGithubRepositoryEventSource;
    const result = await setup({
      credentialRef: GITHUB_ACCOUNT,
      repository: 'acme/widgets',
      ...(kind === 'checks' ? { checks } : {}),
    }, automationContext({ connectedAccounts, http }));

    expect(PluginEventAutomationSetupResultV1Schema.parse(result)).toEqual({
      v: 1,
      sourceInstanceId: kind === 'checks' ? `github:repository:77:pull-request:7:head:${checks.headSha}:checks:required` : 'github:repository:77',
      sourceContractVersion: 1,
      sourceConfig: {
        v: 1,
        credentialRef: GITHUB_ACCOUNT,
        ...(kind === 'checks' ? { checks } : {}),
        repository: {
          v: 1,
          repositoryId: '77',
          owner: 'acme',
          name: 'widgets',
          nameWithOwner: 'acme/widgets',
        },
      },
      displayLabel: kind === 'checks' ? 'acme/widgets#7 · required checks' : 'acme/widgets',
    });
    expect(connectedAccounts.materialize).toHaveBeenCalledOnce();
    expect(connectedAccounts.materialize).toHaveBeenCalledWith(
      'github-connected-account',
      {
        kind: 'httpHeaders',
        origin: 'https://api.github.com',
        headerNames: ['authorization'],
      },
      expect.objectContaining({
        expectedAccount: GITHUB_ACCOUNT,
        signal: expect.anything(),
      }),
    );
    expect(JSON.stringify(result)).not.toContain('exact-account-token');
  });

  it('fails with a typed repository-not-found result without inventing a credential fallback', async () => {
    const connectedAccounts = {
      materialize: vi.fn(async () => ({
        kind: 'httpHeaders' as const,
        headers: { Authorization: 'Bearer exact-account-token' },
      })),
    };
    const http = { request: vi.fn(async () => jsonResponse({ message: 'Not Found' }, 404)) };

    await expect(setupGithubRepositoryEventSource({
      credentialRef: GITHUB_ACCOUNT,
      repository: 'acme/missing',
    }, automationContext({ connectedAccounts, http }))).rejects.toMatchObject({
      code: 'github_repository_not_found',
    });
    expect(connectedAccounts.materialize).toHaveBeenCalledOnce();
  });

  it('keeps non-404 GitHub resolution failures distinct from a missing repository', async () => {
    const token = 'exact-account-token';
    const connectedAccounts = {
      materialize: vi.fn(async () => ({
        kind: 'httpHeaders' as const,
        headers: { Authorization: `Bearer ${token}` },
      })),
    };
    const http = { request: vi.fn(async () => jsonResponse({ message: token }, 503)) };

    const error = await setupGithubRepositoryEventSource({
      credentialRef: GITHUB_ACCOUNT,
      repository: 'acme/widgets',
    }, automationContext({ connectedAccounts, http })).then(
      () => null,
      (rejection: unknown) => rejection,
    );

    expect(error).toMatchObject({
      code: 'github_repository_unavailable',
    });
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain(token);
  });

  it('turns malformed successful GitHub repository data into a typed failure', async () => {
    const connectedAccounts = {
      materialize: vi.fn(async () => ({
        kind: 'httpHeaders' as const,
        headers: { Authorization: 'Bearer exact-account-token' },
      })),
    };
    const http = {
      request: vi.fn(async () => jsonResponse({
        id: 'not-a-decimal-id',
        name: 'widgets',
        full_name: 'acme/widgets',
        owner: { login: 'acme' },
      })),
    };

    await expect(setupGithubRepositoryEventSource({
      credentialRef: GITHUB_ACCOUNT,
      repository: 'acme/widgets',
    }, automationContext({ connectedAccounts, http }))).rejects.toMatchObject({
      code: 'github_repository_response_invalid',
    });
  });

  it('honors the invocation cancellation signal before issuing provider I/O', async () => {
    const controller = new AbortController();
    const reason = new Error('GitHub source setup retired');
    controller.abort(reason);
    const connectedAccounts = {
      materialize: vi.fn(async () => ({
        kind: 'httpHeaders' as const,
        headers: { Authorization: 'Bearer exact-account-token' },
      })),
    };
    const http = { request: vi.fn() };

    await expect(setupGithubRepositoryEventSource({
      credentialRef: GITHUB_ACCOUNT,
      repository: 'acme/widgets',
    }, automationContext({ connectedAccounts, http, signal: controller.signal }))).rejects.toBe(reason);
    expect(connectedAccounts.materialize).not.toHaveBeenCalled();
    expect(http.request).not.toHaveBeenCalled();
  });

  it('stops after cancellation races with exact-account materialization', async () => {
    const controller = new AbortController();
    const reason = new Error('GitHub source setup retired during account materialization');
    const connectedAccounts = {
      materialize: vi.fn(async () => {
        controller.abort(reason);
        return {
          kind: 'httpHeaders' as const,
          headers: { Authorization: 'Bearer exact-account-token' },
        };
      }),
    };
    const http = { request: vi.fn() };

    await expect(setupGithubRepositoryEventSource({
      credentialRef: GITHUB_ACCOUNT,
      repository: 'acme/widgets',
    }, automationContext({ connectedAccounts, http, signal: controller.signal }))).rejects.toBe(reason);
    expect(connectedAccounts.materialize).toHaveBeenCalledOnce();
    expect(http.request).not.toHaveBeenCalled();
  });

  it('preserves an exact-account currentness refusal without falling back to another credential', async () => {
    const connectedAccounts = {
      materialize: vi.fn(async () => {
        throw new PluginError({
          code: 'plugin_final_generation_retired',
          message: 'Plugin generation is no longer current',
        });
      }),
    };
    const http = { request: vi.fn() };

    await expect(setupGithubRepositoryEventSource({
      credentialRef: GITHUB_ACCOUNT,
      repository: 'acme/widgets',
    }, automationContext({ connectedAccounts, http }))).rejects.toMatchObject({
      code: 'plugin_final_generation_retired',
    });
    expect(connectedAccounts.materialize).toHaveBeenCalledWith(
      'github-connected-account',
      {
        kind: 'httpHeaders',
        origin: 'https://api.github.com',
        headerNames: ['authorization'],
      },
      expect.objectContaining({
        expectedAccount: GITHUB_ACCOUNT,
        signal: expect.anything(),
      }),
    );
    expect(http.request).not.toHaveBeenCalled();
  });

  it('rejects a different Connected Account before materialization', async () => {
    const connectedAccounts = { materialize: vi.fn() };
    const http = { request: vi.fn() };

    await expect(setupGithubRepositoryEventSource({
      credentialRef: {
        service: {
          pluginId: 'happier.scm.forge.github',
          localId: 'other-account',
        },
        accountId: 'account-other',
      },
      repository: 'acme/widgets',
    }, automationContext({ connectedAccounts, http }))).rejects.toMatchObject({
      code: 'github_setup_credential_invalid',
    });
    expect(connectedAccounts.materialize).not.toHaveBeenCalled();
    expect(http.request).not.toHaveBeenCalled();
  });

  it('rejects a malformed repository before materialization', async () => {
    const connectedAccounts = { materialize: vi.fn() };
    const http = { request: vi.fn() };

    await expect(setupGithubRepositoryEventSource({
      credentialRef: GITHUB_ACCOUNT,
      repository: 'acme/widgets/extra',
    }, automationContext({ connectedAccounts, http }))).rejects.toMatchObject({
      code: 'github_setup_repository_invalid',
    });
    expect(connectedAccounts.materialize).not.toHaveBeenCalled();
    expect(http.request).not.toHaveBeenCalled();
  });

  it('rejects tampered setup input before materialization', async () => {
    const connectedAccounts = { materialize: vi.fn() };
    const http = { request: vi.fn() };

    await expect(setupGithubRepositoryEventSource({
      credentialRef: GITHUB_ACCOUNT,
      repository: 'acme/widgets',
      unexpected: 'tampered',
    }, automationContext({ connectedAccounts, http }))).rejects.toMatchObject({
      code: 'github_setup_input_invalid',
    });
    expect(connectedAccounts.materialize).not.toHaveBeenCalled();
    expect(http.request).not.toHaveBeenCalled();
  });
});

describe('GitHub Automation Event history-gap reset', () => {
  it('looks up one exact definition and confirms its revision around provider I/O and checkpoint CAS', async () => {
    const source = {
      automationId: 'automation-a',
      triggerId: 'trigger-a',
      triggerRevision: 1,
      eventRef: { pluginId: GITHUB_PLUGIN_ID, localId: GITHUB_AUTOMATION_EVENT_LOCAL_IDS.push },
      sourceInstanceId: 'github:repository:77',
      sourceSelectorId: '00000000-0000-4000-8000-000000000001',
      sourceContractVersion: 1,
      sourceConfig: {
        v: 1,
        credentialRef: GITHUB_ACCOUNT,
        repository: {
          v: 1,
          repositoryId: '77',
          owner: 'acme',
          name: 'widgets',
          nameWithOwner: 'acme/widgets',
        },
      },
      observationTransport: {
        kind: 'checkpointedPull' as const,
        watcherMaterializationRef: {
          pluginId: GITHUB_PLUGIN_ID,
          machineId: 'machine-1',
          materializationId: 'materialization-1',
        },
      },
      filter: null,
      maximumObservationAgeMs: null,
    } satisfies Extract<PluginActionResultById['automation.event.sources.list'], Readonly<{ kind: 'page' }>>['definitions'][number];
    const row = createGithubAutomationEventCheckpointRowV1({
      checkpointRowId: createGithubAutomationEventCheckpointRowId({
        automationId: source.automationId,
        triggerId: source.triggerId,
        eventRef: source.eventRef,
        sourceSelectorId: source.sourceSelectorId,
      }),
      automationId: source.automationId,
      triggerId: source.triggerId,
      eventRef: source.eventRef,
      sourceSelectorId: source.sourceSelectorId,
      sourceInstanceId: source.sourceInstanceId,
      sourceContractVersion: source.sourceContractVersion,
      cursor: {
        v: 1,
        observationStartsAtMs: 1,
        observedAtMs: 1,
        seenEventIds: [],
        etag: 'old-etag',
      },
      lastContiguousOccurrenceId: null,
      baseline: { kind: 'currentHead', establishedAt: 1 },
      lastEvaluatedTriggerRevision: 1,
      continuity: {
        v: 1,
        endpointKind: 'repositoryEvents',
        repositoryId: '77',
        historyGap: true,
      },
    });
    const collection = {
      get: vi.fn(async () => ({ rowId: row.id, revision: 1, value: row })),
      put: vi.fn(async () => ({ rowId: row.id, revision: 2, value: row })),
    };
    const pages = Array.from({ length: 21 }, (_, index) => (
      index === 20
        ? source
        : {
          ...source,
          automationId: `automation-${index + 1}`,
          sourceSelectorId: `00000000-0000-4000-8000-${String(index + 2).padStart(12, '0')}`,
        }
    ));
    const selector = {
      automationId: source.automationId,
      triggerId: source.triggerId,
      triggerRevision: source.triggerRevision,
      sourceSelectorId: source.sourceSelectorId,
    };
    const sourceListInputs: unknown[] = [];
    let catalogRevision = '7';
    let hasSource = true;
    let sourcePageCalls = 0;
    const actions = {
      execute: vi.fn(async (actionId: string, actionInput: unknown) => {
        if (actionId === 'automation.event.sources.list') {
          sourceListInputs.push(actionInput);
          const request = actionInput as Readonly<{ knownRevision?: string; definition?: typeof selector }>;
          if (request.definition !== undefined) {
            const matches = hasSource && Object.keys(selector).every((key) => (
              request.definition?.[key as keyof typeof selector] === selector[key as keyof typeof selector]
            ));
            return matches && request.knownRevision === catalogRevision
              ? { kind: 'unchanged' as const, revision: catalogRevision }
              : { kind: 'page' as const, revision: catalogRevision, definitions: matches ? [source] : [], nextCursor: null };
          }
          return request.knownRevision === undefined
            ? {
              kind: 'page' as const,
              revision: '7',
              definitions: [pages[sourcePageCalls]!],
              nextCursor: sourcePageCalls++ === pages.length - 1 ? null : `page-${sourcePageCalls}`,
            }
            : { kind: 'unchanged' as const, revision: '7' };
        }
        if (actionId === 'automation.event.source.status.report') return {};
        throw new Error(`unexpected Action ${actionId}`);
      }),
    };
    const withNext = (body: unknown, url: string) => ({ ...jsonResponse(body), headers: { link: `<${url}>; rel="next"` } });
    const nextPage = 'https://api.github.com/repositories/77/events?per_page=100&page=2';
    const httpRequest = vi.fn(async (request: { url: string }) => new URL(request.url).searchParams.has('page')
      ? jsonResponse([])
      : withNext([{
        id: '100', created_at: '2026-11-13T22:00:00Z',
        repo: { id: 77, name: 'acme/widgets' }, type: 'PullRequestEvent',
        payload: { action: 'opened', number: 1, pull_request: { id: 1, number: 1, url: 'https://api.github.com/repos/acme/widgets/pulls/1', base: {}, head: {} } },
      }], nextPage));
    const context = {
      plugin: { id: GITHUB_PLUGIN_ID, version: '0.0.0' },
      contribution: {
        id: 'automation/reset-repository-event-baseline-v1',
        qualifiedId: `${GITHUB_PLUGIN_ID}/actions/automation/reset-repository-event-baseline-v1`,
      },
      surface: 'plugin' as const,
      signal: new AbortController().signal,
      services: {
        actions,
        connectedAccounts: {
          materialize: vi.fn(async () => ({
            kind: 'httpHeaders' as const,
            headers: { Authorization: 'Bearer exact-account-token' },
          })),
        },
        http: createPluginHttpFixture({ request: httpRequest }),
        storage: { account: { collection: vi.fn(() => collection) } },
      },
    } as unknown as PluginInvocationContext;

    await expect(resetGithubRepositoryEventHistoryGap({
      automationId: source.automationId,
      triggerId: source.triggerId,
      triggerRevision: source.triggerRevision,
      sourceSelectorId: source.sourceSelectorId,
    }, context)).resolves.toEqual({ kind: 'baselined' });
    expect(httpRequest.mock.calls.map(([request]) => request.url)).toEqual([
      'https://api.github.com/repos/acme/widgets/events?per_page=100',
      nextPage,
    ]);

    // The provider consumes the persisted source ref through ordinary exact
    // materialization. It never substitutes a listed account or a caller
    // selection; the host operation binding is what authorizes this ref.
    expect(context.services.connectedAccounts.materialize).toHaveBeenCalledWith(
      GITHUB_CONNECTED_ACCOUNT_PURPOSE,
      {
        kind: 'httpHeaders',
        origin: 'https://api.github.com',
        headerNames: ['authorization'],
      },
      { signal: context.signal, expectedAccount: GITHUB_ACCOUNT },
    );

    const exactRead = { transport: { kind: 'checkpointedPull' }, definition: selector };
    expect(sourceListInputs).toEqual([
      exactRead,
      { ...exactRead, knownRevision: '7' },
      { ...exactRead, knownRevision: '7' },
    ]);
    expect(collection.put).toHaveBeenCalledWith(expect.anything(), { expectedRevision: 1, signal: context.signal });

    collection.put.mockClear();
    httpRequest.mockClear().mockImplementationOnce(async () => {
      catalogRevision = '8';
      return jsonResponse([]);
    });
    await expect(resetGithubRepositoryEventHistoryGap(selector, context)).resolves.toEqual({ kind: 'stale' });
    expect(collection.put).not.toHaveBeenCalled();

    collection.put.mockRejectedValueOnce(new PluginError({ code: 'plugin_collection_conflict', message: 'Checklist changed' }));
    httpRequest.mockResolvedValueOnce(jsonResponse([]));
    await expect(resetGithubRepositoryEventHistoryGap(selector, context)).resolves.toEqual({ kind: 'stale' });

    httpRequest.mockClear();
    await expect(resetGithubRepositoryEventHistoryGap({ ...selector, triggerRevision: 2 }, context)).resolves.toEqual({ kind: 'stale' });
    hasSource = false;
    await expect(resetGithubRepositoryEventHistoryGap(selector, context)).resolves.toEqual({ kind: 'stale' });
    expect(httpRequest).not.toHaveBeenCalled();
    hasSource = true;

    sourcePageCalls = 0;
    httpRequest.mockClear().mockResolvedValueOnce(withNext([], 'https://api.github.com/repositories/78/events?per_page=100&page=2'));
    await expect(resetGithubRepositoryEventHistoryGap({
      automationId: source.automationId, triggerId: source.triggerId,
      triggerRevision: source.triggerRevision, sourceSelectorId: source.sourceSelectorId,
    }, context)).rejects.toMatchObject({ data: { failureCause: { phase: 'github.automation.baseline' } } });
    expect(httpRequest).toHaveBeenCalledTimes(1);

    sourcePageCalls = 0;
    httpRequest.mockResolvedValueOnce(jsonResponse({ invalid: true }));
    await expect(resetGithubRepositoryEventHistoryGap({
      automationId: source.automationId, triggerId: source.triggerId,
      triggerRevision: source.triggerRevision, sourceSelectorId: source.sourceSelectorId,
    }, context)).rejects.toMatchObject({ data: { failureCause: { phase: 'github.automation.baseline', errorClass: 'Error' } } });

  });
});

describe('GitHub pull request checks, run check now', () => {
  const sha = 'a'.repeat(40);
  const selector = { automationId: 'automation-checks', triggerId: 'trigger-checks', triggerRevision: 1,
    sourceSelectorId: '00000000-0000-4000-8000-000000000009' };
  const providerTime = Date.parse('2026-08-10T12:00:00Z');

  function harness(input: Readonly<{ conclusion: 'FAILURE' | 'SUCCESS' | null; admission?: unknown; eventLocalId?: string; known?: boolean }>) {
    const source = {
      ...selector,
      eventRef: { pluginId: GITHUB_PLUGIN_ID, localId: input.eventLocalId ?? GITHUB_AUTOMATION_EVENT_LOCAL_IDS.checksFailed },
      sourceInstanceId: `github:repository:77:pull-request:7:head:${sha}:checks:all`, sourceContractVersion: 1,
      sourceConfig: { v: 1, credentialRef: GITHUB_ACCOUNT,
        repository: { v: 1, repositoryId: '77', owner: 'acme', name: 'widgets', nameWithOwner: 'acme/widgets' },
        checks: { pullRequestNumber: 7, headSha: sha, selection: 'all' } },
      observationTransport: { kind: 'checkpointedPull', watcherMaterializationRef: {
        pluginId: GITHUB_PLUGIN_ID, machineId: 'machine-1', materializationId: 'materialization-1' } },
      filter: null, maximumObservationAgeMs: null,
    };
    const admissions: PluginActionInputById['automation.event.admit'][] = [];
    const request = vi.fn(async () => jsonResponse({ data: { repository: { pullRequest: {
      headRefOid: sha, commits: { nodes: [{ commit: { oid: sha, statusCheckRollup: { contexts: {
        nodes: [{ __typename: 'CheckRun', id: 'check-1', name: 'build', status: input.conclusion === null ? 'IN_PROGRESS' : 'COMPLETED',
          conclusion: input.conclusion, isRequired: true, detailsUrl: null, startedAt: null,
          completedAt: input.conclusion === null ? null : '2026-08-10T12:00:00Z', checkSuite: { createdAt: '2026-08-10T12:00:00Z' } }],
        pageInfo: { hasNextPage: false, endCursor: null },
      } } } }] },
    } } } }));
    const context = {
      plugin: { id: GITHUB_PLUGIN_ID, version: '0.0.0' }, surface: 'ui' as const, signal: new AbortController().signal,
      services: {
        actions: { execute: vi.fn(async (id: string, actionInput: unknown) => {
          if (id === 'automation.event.sources.list') {
            return { kind: 'page', revision: '7', definitions: input.known === false ? [] : [source], nextCursor: null };
          }
          if (id === 'automation.event.admit') {
            admissions.push(AutomationEventAdmitInputV1Schema.parse(actionInput));
            return { results: [input.admission ?? { kind: 'admitted', runId: 'run-1', checkpointSafe: true }] };
          }
          throw new Error(`unexpected Action ${id}`);
        }) },
        connectedAccounts: { materialize: vi.fn(async () => ({ kind: 'httpHeaders' as const, headers: { Authorization: 'Bearer token' } })) },
        http: createPluginHttpFixture({ request }),
      },
    } as unknown as PluginInvocationContext;
    return { admissions, request, run: () => checkGithubPullRequestChecksNow({ ...selector, credentialRef: GITHUB_ACCOUNT }, context) };
  }

  it('offers the App one Action whose events and results both sides read alike', () => {
    const action = PLUGIN_MANIFEST.contributes.actions?.find(({ id }) => id === GITHUB_EVENT_SETUP_ACTIONS_V1.checksNow);
    if (!action?.resultSchema) throw new Error('Expected the check-now Action');
    expect(action.surfaces).toContain('ui');
    const accepts = compilePluginJsonSchema(action.resultSchema);
    for (const result of [{ kind: 'started', runId: 'run-1' }, { kind: 'alreadyRan', runId: 'run-1' }, { kind: 'notMatched', state: 'passed' },
      { kind: 'notStarted', reason: 'filtered' }, { kind: 'stale' }]) {
      expect(accepts(result)).toBe(true);
      expect(GithubChecksNowResultV1Schema.parse(result)).toEqual(result);
    }
    const { checksCompleted, checksFailed, checksPassed, push } = GITHUB_AUTOMATION_EVENT_LOCAL_IDS;
    expect([checksCompleted, checksFailed, checksPassed, push].map(localId => isGithubChecksEventV1({ pluginId: GITHUB_PLUGIN_ID, localId })))
      .toEqual([true, true, true, false]);
  });

  it('starts a Run for the check state GitHub reports now, as the occurrence the watcher would report', async () => {
    const h = harness({ conclusion: 'FAILURE' });
    await expect(h.run()).resolves.toEqual({ kind: 'started', runId: 'run-1' });
    expect(h.request).toHaveBeenCalledTimes(1);
    expect(h.admissions).toHaveLength(1);
    expect(h.admissions[0]).toMatchObject({ definitions: [selector], occurredAt: providerTime,
      eventRef: { pluginId: GITHUB_PLUGIN_ID, localId: GITHUB_AUTOMATION_EVENT_LOCAL_IDS.checksFailed },
      payload: { checks: { headSha: sha, state: 'failed' } } });
    expect(h.admissions[0]!.occurrenceId).toContain(`:pull-request:7:head:${sha}:checks:all:`);
  });

  it('starts nothing and names the current state when the trigger does not match it', async () => {
    for (const [conclusion, state] of [['SUCCESS', 'passed'], [null, 'pending']] as const) {
      const h = harness({ conclusion });
      await expect(h.run()).resolves.toEqual({ kind: 'notMatched', state });
      expect(h.admissions).toHaveLength(0);
    }
  });

  it('passes on what the Home decided', async () => {
    await expect(harness({ conclusion: 'FAILURE', admission: { kind: 'rejoined', runId: 'run-0', checkpointSafe: true } }).run())
      .resolves.toEqual({ kind: 'alreadyRan', runId: 'run-0' });
    await expect(harness({ conclusion: 'FAILURE', admission: { kind: 'skipped', reason: 'filtered', checkpointSafe: true } }).run())
      .resolves.toEqual({ kind: 'notStarted', reason: 'filtered' });
    await expect(harness({ conclusion: 'FAILURE', admission: { kind: 'blocked', reason: 'capacity', checkpointSafe: false } }).run())
      .resolves.toEqual({ kind: 'notStarted', reason: 'capacity' });
  });

  it('reads nothing from GitHub for a trigger that changed or watches something else', async () => {
    for (const h of [harness({ conclusion: 'FAILURE', known: false }), harness({ conclusion: 'FAILURE', eventLocalId: GITHUB_AUTOMATION_EVENT_LOCAL_IDS.push })]) {
      await expect(h.run()).resolves.toEqual({ kind: 'stale' });
      expect(h.request).not.toHaveBeenCalled();
    }
  });
});
