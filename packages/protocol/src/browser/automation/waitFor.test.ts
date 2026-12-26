import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

it('runs the Home source loader’s serialized matcher in the page realm', () => {
  const cwd = resolve(import.meta.dirname, '../../../../..');
  const result = spawnSync(process.execPath, [
    '--conditions=happier-source', '--import', './packages/cli-common/registerSourceRuntime.mjs', '--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import { runInNewContext } from 'node:vm';
      import { synthesizeBrowserWaitMatcher } from './packages/protocol/src/browser/automation/waitFor.ts';
      const read = runInNewContext(synthesizeBrowserWaitMatcher());
      const element = { textContent: '12 https://example.test/boxes?token=one' };
      const baseline = read(element, { kind: 'text_changed' });
      assert.equal(baseline.text, element.textContent);
      assert.equal(typeof baseline.revision, 'number');
      const condition = { kind: 'text_changed', since: baseline.revision };
      assert.equal(read(element, condition), null);
      element.textContent = '12 https://example.test/boxes?token=two';
      const changed = read(element, condition);
      assert.equal(changed.text, element.textContent);
      assert.notEqual(changed.revision, baseline.revision);
    `,
  ], { cwd, encoding: 'utf8' });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
});
