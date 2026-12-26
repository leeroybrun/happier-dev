// @vitest-environment jsdom
import { act } from 'react';
import type { JsonValue } from '@happier-dev/plugin-sdk';
import { createPluginUiTestkit, createSurfaceContextFixture } from '@happier-dev/plugin-sdk/testing';
import type { PluginUiTestkit } from '@happier-dev/plugin-sdk/testing';
import { createPluginUiRnwSemanticSurfaceAdapter } from '@happier-dev/plugin-ui/testing';
import { TRIAGE_SOURCES_READ_CONFIGURED_ACTION_REF_V1 } from '@happier-dev/triage-protocol/v1';
import { CONNECTED_SERVICES_ACCOUNTS_LIST_ACTION_ID_V1, emptySavedAccounts } from '../../../../../triage-sources/src/settings/connectedAccounts.test-support.js';
import { afterEach, describe, expect, it } from 'vitest';

import { BITBUCKET_PLUGIN_ID, BITBUCKET_TRIAGE_CONTRIBUTION_ID } from '../../bitbucketContracts.js';
import { BITBUCKET_CONNECTED_ACCOUNT_SERVICE_ID, BITBUCKET_TRIAGE_ACTION_IDS } from '../../triage/source/descriptor.js';
import { BITBUCKET_TRIAGE_DESCRIPTOR } from '../../triage/source/descriptor.js';

import { renderSurface } from './renderSettingsSurface.js';

/**
 * What Bitbucket Cloud contributes to the shared PRs & Issues settings page.
 *
 * The page's behaviour — every lifecycle arm, every failure sentence, and the
 * fact that a configuration survives a remount — is owned and proved once in
 * `@happier-dev/triage-sources`. Repeating those cases here would be six
 * copies of one contract again. What is genuinely per-source is the identity this
 * artifact hands the factory, and that is what these cases mount and read: a page
 * wired to another plugin's Action would list scopes the user cannot configure
 * here, and one wired to a sibling Action would enumerate the wrong thing.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const recorded: { action: unknown; input: unknown }[] = [];
const mounted: PluginUiTestkit[] = [];

async function executeAction(
  { action, input }: Readonly<{ action: unknown; input: unknown }>,
): Promise<JsonValue> {
  recorded.push({ action, input });
  if (action === CONNECTED_SERVICES_ACCOUNTS_LIST_ACTION_ID_V1) return emptySavedAccounts;
  const ref = action as Readonly<{ pluginId?: string; localId?: string }>;
  if (ref.localId === BITBUCKET_TRIAGE_ACTION_IDS.listInstances) {
    return { kind: 'complete', candidates: [], failures: [] };
  }
  return { kind: 'read', status: 'complete', instances: [] };
}

async function mountSettings(): Promise<PluginUiTestkit> {
  let fixture!: PluginUiTestkit;
  await act(async () => {
    fixture = await createPluginUiTestkit({
      identity: { instanceId: 'fixture-instance-164', mountNonce: 'fixture-mount-164' },
      authorPlugin: { id: BITBUCKET_PLUGIN_ID, version: '0.0.0' },
      surface: renderSurface,
      surfaceContext: createSurfaceContextFixture(),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        executeAction: async ({ action, input }) => await executeAction({ action, input }),
      },
    });
  });
  mounted.push(fixture);
  return fixture;
}

afterEach(async () => {
  recorded.splice(0);
  for (const fixture of mounted.splice(0)) await fixture.dispose();
});

describe('the mounted Bitbucket Cloud PRs & Issues settings page', () => {
  it('asks its own plugin what it can reach, and the target for the rest', async () => {
    await mountSettings();

    expect(recorded.map((entry) => entry.action)).toEqual([
      { pluginId: BITBUCKET_PLUGIN_ID, localId: BITBUCKET_TRIAGE_ACTION_IDS.listInstances },
      { ...TRIAGE_SOURCES_READ_CONFIGURED_ACTION_REF_V1 },
      CONNECTED_SERVICES_ACCOUNTS_LIST_ACTION_ID_V1,
    ]);
    // Opening the settings page reads state without configuring anything.
    expect(recorded.map((entry) => entry.input)).toEqual([
      { v: 1 },
      { v: 1, source: { pluginId: BITBUCKET_PLUGIN_ID, localId: BITBUCKET_TRIAGE_CONTRIBUTION_ID } },
      { service: { pluginId: BITBUCKET_PLUGIN_ID, localId: BITBUCKET_CONNECTED_ACCOUNT_SERVICE_ID } },
    ]);
  });

  it('names this source the way its own descriptor spells it', async () => {
    const page = await mountSettings();

    const heading = `${BITBUCKET_TRIAGE_DESCRIPTOR.displayName} in PRs & Issues`;
    await expect(page.getByText(heading)).resolves.toEqual({ content: heading });
  });
});
