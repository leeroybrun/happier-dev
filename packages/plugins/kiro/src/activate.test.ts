import { createPluginTestkit } from '@happier-dev/plugin-sdk/testing';
import { describe, expect, it } from 'vitest';

import { activate } from './activate.js';
import { PLUGIN_MANIFEST } from './manifest.js';

describe('Kiro activation', () => {
  it('reexports the activation compiled by its canonical public plugin definition', async () => {
    expect(Object.keys(PLUGIN_MANIFEST.contributes).sort()).toEqual([
      'agents',
      'connectedAccountDescriptors',
      'settings',
      'systemTools',
    ]);
    expect(await import('./manifest.js')).toEqual(expect.objectContaining({
      KIRO_PLUGIN: expect.objectContaining({ manifest: PLUGIN_MANIFEST, activate }),
    }));
  });

  it('registers the native Session factory and CLI auth callback at activation', async () => {
    const activation = await createPluginTestkit({ manifest: PLUGIN_MANIFEST, module: { activate } });
    expect(activation.registrations()).toContainEqual({ family: 'agents', localId: 'kiro' });
    expect(activation.registration('agents', 'kiro')).toMatchObject({
      cliAuth: { detectAuthStatus: expect.any(Function) },
    });
    expect(activation.registration('agents', 'kiro')?.factory).toBeTypeOf('function');
    await activation.dispose();
  });

  it('declares a custom runtime for the native Session factory', () => {
    expect(PLUGIN_MANIFEST.contributes.agents?.[0]?.runtime).toEqual({ kind: 'custom' });
  });
});
