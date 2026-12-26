import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('loads the Automation API before the occurrence Action specifications', () => {
  const result = spawnSync(process.execPath, [
    '--conditions=happier-source', '--import', './packages/cli-common/registerSourceRuntime.mjs', '--input-type=module', '-e',
    `import assert from 'node:assert/strict';
     const api = await import('./packages/protocol/src/automations/automationApiV3.ts');
     const actions = await import('./packages/protocol/src/automations/occurrenceActions.ts');
     for (const id of actions.AUTOMATION_OCCURRENCE_ACTION_IDS) {
       assert.equal(actions.AutomationOccurrenceOutputSchemas[id], api.AutomationV3RunMutationResponseSchema);
     }`,
  ], {
    cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
    encoding: 'utf8',
  });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
}, 60_000);
