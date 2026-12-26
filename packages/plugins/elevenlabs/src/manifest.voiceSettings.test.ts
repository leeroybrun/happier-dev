import { ingestPluginManifestV2 } from '@happier-dev/protocol';
import { describe, expect, it } from 'vitest';
import { serializeCanonicalPluginManifest } from '../../../../apps/cli/src/plugins/manifest/serialize.js';
import { readPluginTranslationResources } from '../../../../scripts/testing/readPluginTranslationResources.js';

import { PLUGIN_MANIFEST } from './manifest.js';
import {
  ELEVENLABS_VOICE_PROVIDER_DEFAULT_SETTINGS,
  ElevenLabsVoiceProviderSettingsSchema,
} from './protocol/voice/index.js';

const ELEVENLABS_PROCESSING_DISCLOSURE_KEY = 'settingsVoice.realtimeProviders.elevenLabs.privacyDisclosure';
const ELEVENLABS_PROCESSING_DISCLOSURE_FALLBACK = 'Audio and conversation content are sent from this device to ElevenLabs through the ElevenLabs client connection. Depending on the selected setup, Happier may also send ElevenLabs bounded agent instructions, client-tool definitions and results, and authentication or provisioning requests needed for the feature. Happier’s server may participate in hosted authentication and usage accounting, but neither Happier’s server nor relay carries the live conversation audio. ElevenLabs may process and retain received data under your ElevenLabs account settings and its terms. Voice context-sharing controls are separate from this provider processing.';
const SUPPORTED_UI_LOCALES = [
  'en',
  'ru',
  'pl',
  'es',
  'fr',
  'it',
  'pt',
  'ca',
  'de',
  'zh-Hans',
  'zh-Hant',
  'ja',
] as const;

describe('ElevenLabs public Voice settings declaration', () => {
  it('preserves the voice settings contract through the package manifest round trip', () => {
    const source = ingestPluginManifestV2(PLUGIN_MANIFEST);
    if (!source.ok) throw new Error(JSON.stringify(source.diagnostics));
    const published = ingestPluginManifestV2(serializeCanonicalPluginManifest(source.manifest));
    if (!published.ok) throw new Error(JSON.stringify(published.diagnostics));

    const builtDeclaration = published.manifest.contributes.voiceProviders?.[0];
    expect(builtDeclaration).toBeDefined();
    expect(builtDeclaration).not.toHaveProperty('accountMediation');
    expect(builtDeclaration?.capabilities).not.toHaveProperty('readiness');
    expect(builtDeclaration?.settings?.readiness).toEqual([{
      kind: 'setting_nonempty',
      settingId: 'agentId',
      when: { settingId: 'billingMode', equals: 'byo' },
    }]);
  });

  it('is the complete schema/default authority for billing, BYO, and TTS runtime config', () => {
    const declaration = PLUGIN_MANIFEST.contributes.voiceProviders[0];
    const settings = declaration.settings;
    expect(ingestPluginManifestV2(PLUGIN_MANIFEST)).toMatchObject({ ok: true });
    expect(settings?.schemaVersion).toBe(2);
    expect(settings?.privacyDisclosure).toEqual({
      key: ELEVENLABS_PROCESSING_DISCLOSURE_KEY,
      fallback: ELEVENLABS_PROCESSING_DISCLOSURE_FALLBACK,
    });
    expect(settings?.fields.map((field) => field.id)).toEqual([
      'billingMode',
      'tts',
      'agentId',
    ]);
    expect(declaration.capabilities).not.toHaveProperty('readiness');
    expect(declaration.credentials).toMatchObject({
      slot: { id: 'api_key', purpose: 'voice.client-auth.elevenlabs' },
      requirement: { kind: 'when_setting_equals', settingId: 'billingMode', value: 'byo' },
      sources: [{
        kind: 'savedSecret',
        operationProjections: expect.arrayContaining([
          expect.objectContaining({ operation: 'conversation-token', phase: 'prepare' }),
          expect.objectContaining({ operation: 'agent', phase: 'settings' }),
          expect.objectContaining({ operation: 'create-agent', phase: 'settings' }),
          expect.objectContaining({ operation: 'update-agent', phase: 'settings' }),
          expect.objectContaining({ operation: 'delete-tool', phase: 'settings' }),
        ]),
      }],
    });
    expect(settings?.readiness).toEqual([{
      kind: 'setting_nonempty',
      settingId: 'agentId',
      when: { settingId: 'billingMode', equals: 'byo' },
    }]);
    expect(settings?.actions?.map((action) => action.id)).toEqual([
      'create-agent',
      'update-agent',
    ]);
    const defaults = {
      ...Object.fromEntries(settings?.fields.map((field) => [field.id, field.default]) ?? []),
    };
    expect(ElevenLabsVoiceProviderSettingsSchema.parse(defaults))
      .toEqual(ELEVENLABS_VOICE_PROVIDER_DEFAULT_SETTINGS);
    expect(ELEVENLABS_VOICE_PROVIDER_DEFAULT_SETTINGS.tts.voiceSettings)
      .toEqual({ stability: null, similarityBoost: null, speed: null });
    expect(ElevenLabsVoiceProviderSettingsSchema.safeParse({
      ...defaults,
      extra: true,
    }).success).toBe(false);
  });

  it('owns its Voice processing disclosure as a complete localized UI contract', () => {
    const translations = PLUGIN_MANIFEST.contributes.ui?.translations ?? [];
    expect(translations.map((translation) => translation.locale).sort())
      .toEqual([...SUPPORTED_UI_LOCALES].sort());

    const packaged = readPluginTranslationResources(new URL('../', import.meta.url), PLUGIN_MANIFEST);
    const missing = Object.entries(packaged).flatMap(([locale, messages]) => {
      const value = messages[ELEVENLABS_PROCESSING_DISCLOSURE_KEY];
      return typeof value === 'string' && value.trim().length > 0
        ? []
        : [`${locale}: ${ELEVENLABS_PROCESSING_DISCLOSURE_KEY}`];
    });
    expect(missing).toEqual([]);

    expect(packaged.en[ELEVENLABS_PROCESSING_DISCLOSURE_KEY])
      .toBe(ELEVENLABS_PROCESSING_DISCLOSURE_FALLBACK);
  });

  it('declares the paginated provider voice endpoint and exact voice lookup', () => {
    expect(ingestPluginManifestV2(PLUGIN_MANIFEST)).toMatchObject({ ok: true });
    const voices = PLUGIN_MANIFEST.contributes.voiceProviders[0].credentials?.hostMediated?.operations.find(operation => operation.id === 'voices');
    expect(voices).toMatchObject({
      request: { pathTemplate: '/v2/voices', queryTemplate: [{ name: 'page_size', value: '100' }, { name: 'include_total_count', value: 'false' }] },
      parameters: { mapping: [
        { parameter: 'nextPageToken', target: { kind: 'query', name: 'next_page_token' } },
        { parameter: 'voiceId', target: { kind: 'query', name: 'voice_ids' } },
      ] },
    });
  });

  it('declares bounded cursor pagination for provisioning tool discovery', () => {
    const declaration = PLUGIN_MANIFEST.contributes.voiceProviders[0];
    const toolsOperation = declaration.credentials?.hostMediated?.operations.find(
      (operation) => operation.id === 'tools',
    );

    expect(toolsOperation).toMatchObject({
      request: {
        queryTemplate: [{ name: 'page_size', value: '100' }],
      },
      parameters: {
        schema: {
          type: 'object',
          properties: {
            cursor: {
              type: 'string',
              minLength: 1,
              maxLength: 512,
            },
          },
          additionalProperties: false,
        },
        mapping: [{
          parameter: 'cursor',
          target: { kind: 'query', name: 'cursor' },
        }],
      },
    });
  });

  it('declares bounded cursor pagination for provisioning agent discovery', () => {
    const declaration = PLUGIN_MANIFEST.contributes.voiceProviders[0];
    const agentsOperation = declaration.credentials?.hostMediated?.operations.find(
      (operation) => operation.id === 'agents',
    );

    expect(agentsOperation).toMatchObject({
      request: {
        queryTemplate: [
          { name: 'page_size', value: '50' },
          { name: 'search', value: 'Happier Voice' },
        ],
      },
      parameters: {
        schema: {
          type: 'object',
          properties: {
            cursor: {
              type: 'string',
              minLength: 1,
              maxLength: 512,
            },
          },
          additionalProperties: false,
        },
        mapping: [{
          parameter: 'cursor',
          target: { kind: 'query', name: 'cursor' },
        }],
      },
    });
  });

  it('declares a bounded selected-agent read before reconciling its client tools', () => {
    const declaration = PLUGIN_MANIFEST.contributes.voiceProviders[0];
    const agentOperation = declaration.credentials?.hostMediated?.operations.find(
      (operation) => operation.id === 'agent',
    );

    expect(agentOperation).toMatchObject({
      purpose: 'voice.provision.agent.get',
      effect: 'read',
      request: {
        method: 'GET',
        pathTemplate: '/v1/convai/agents/{agentId}',
      },
      parameters: {
        schema: {
          type: 'object',
          properties: {
            agentId: {
              type: 'string',
              minLength: 1,
              maxLength: 256,
            },
          },
          required: ['agentId'],
          additionalProperties: false,
        },
        mapping: [{
          parameter: 'agentId',
          target: { kind: 'path', placeholder: 'agentId', encoding: 'uri_component' },
        }],
      },
    });
  });

  it('declares a bodyless force-false delete for provisioning cleanup', () => {
    const declaration = PLUGIN_MANIFEST.contributes.voiceProviders[0];
    const deleteToolOperation = declaration.credentials?.hostMediated?.operations.find(
      (operation) => operation.id === 'delete-tool',
    );

    expect(deleteToolOperation).toMatchObject({
      purpose: 'voice.provision.tool.delete',
      effect: 'mutation',
      request: {
        origin: 'https://api.elevenlabs.io',
        pathTemplate: '/v1/convai/tools/{toolId}',
        queryTemplate: [{ name: 'force', value: 'false' }],
        headerTemplate: [{ name: 'accept', value: 'application/json' }],
        bodyTemplate: { kind: 'none' },
        method: 'DELETE',
        credential: { kind: 'httpHeader', name: 'xi-api-key', format: 'raw' },
        redirect: 'error',
        maxBodyBytes: 0,
        contentTypes: [],
      },
      parameters: {
        schema: {
          type: 'object',
          properties: {
            toolId: { type: 'string', minLength: 1, maxLength: 256 },
          },
          required: ['toolId'],
          additionalProperties: false,
        },
        mapping: [{
          parameter: 'toolId',
          target: { kind: 'path', placeholder: 'toolId', encoding: 'uri_component' },
        }],
      },
      response: { maxBytes: 0, contentTypes: [] },
    });
  });
});
