import { describe, expect, it } from 'vitest';
import { TeamCredentialResourceCatalogEntryV1Schema } from '@happier-dev/protocol/teams';

import { t } from '@/text';
import { resourceShortUnavailableLabel } from '@/components/settings/teams/credentials/readinessPresentation';
import { resolveNewSessionTeamModelRequirement } from '@/components/sessions/new/hooks/screenModel/useNewSessionTeamCredentialModelState';
import { buildTeamCredentialModelPickerSections } from './buildTeamCredentialModelPickerSections';

describe('Team accounts in the model list', () => {
    const agentTargetKey = 'agent:happier.agent.codex/codex';
    const account = (id: string, ways: readonly ('brokered' | 'direct')[], sessionUsePolicy = 'team_visibility_required') =>
        TeamCredentialResourceCatalogEntryV1Schema.parse({
            id, teamId: 'studio', displayName: null, resourceRevision: 1, readiness: { kind: 'available' }, recoveryAction: null,
            mayBroker: true, mayReceiveDirect: true, directMaterialState: 'current', sessionUsePolicy,
            sourcePresentation: { kind: 'provider', provider: null },
            providerModels: ways.flatMap(deliveryMode => ['a', 'b'].map(modelId => ({
                selection: { kind: 'team_credential_provider_model', resourceId: id, teamId: 'studio',
                    expectedResourceRevision: 1, deliveryMode, agentTargetKey, modelId },
                descriptor: { id: modelId, name: `Model ${modelId}` },
                application: { agentTargetKey, implementationIdentity: { pluginId: 'provider.openai', localId: 'openai' },
                    endpointTemplateId: 'responses', protocol: 'openai-responses' },
                sourceRevision: 'source-v1', availability: 'available',
                ...(deliveryMode === 'direct' ? { direct: { sourceMemberKey: 'slot', sourceVersion: 'source-v1' } } : {}),
            }))),
        });
    const build = (...resources: ReturnType<typeof account>[]) => buildTeamCredentialModelPickerSections({
        declarationContext: { kind: 'account' }, agentTargetKey, teamCredentialResources: resources,
        teamCredentialDisplayNames: { first: 'First', second: 'Second' }, teamNameById: { studio: 'Studio' }, homeNameByTeamId: { studio: 'This Home' },
    });
    const visible = t('teams.credentials.usePolicy.visibilityNote');
    const readable = t('teams.credentials.directUse.sharedUserVisibility');

    it('heads each account with its own name and Team and says once what choosing it means', () => {
        const [first, second] = build(account('first', ['brokered']), account('second', ['direct']));
        expect([first?.title, second?.title]).toEqual(['First · Studio', 'Second · Studio']);
        expect(first?.note).toBe(visible);
        expect(second?.note).toBe(`${visible} ${readable}`);
        for (const section of [first!, second!]) {
            expect(section.options.map(option => option.description)).toEqual([undefined, undefined]);
        }
        expect(build(account('first', ['brokered'], 'personal_allowed'))[0]?.note).toBeUndefined();
    });

    it('says the way on the rows only when one account is offered both ways', () => {
        const [section] = build(account('first', ['brokered', 'direct']));
        expect(section?.note).toBe(visible);
        expect(section?.options.map(option => option.description)).toEqual([undefined, undefined, readable, readable]);
    });

    it('names the account, its Team and the meaning on a row that stands outside its group', () => {
        const [section] = build(account('first', ['brokered', 'direct']));
        expect(section?.options[0]?.standaloneDescription).toBe(`First · Studio · ${visible}`);
        expect(section?.options[2]?.standaloneDescription).toBe(`First · Studio · ${visible} ${readable}`);
        expect(section?.options[0]?.source?.label).toBe('First · Studio');
    });
});

describe('a shared connection whose key could not be read', () => {
    it('names the connection and its owner in the list and beside Start, and says "try again" once', () => {
        const agentTargetKey = 'agent:happier.agent.codex/codex';
        const resource = TeamCredentialResourceCatalogEntryV1Schema.parse({
            id: 'gateway', teamId: 'studio', displayName: null, sourceOwnerDisplayName: 'Ada', resourceRevision: 1,
            readiness: { kind: 'broker_unavailable', reason: 'projection_unavailable' }, recoveryAction: 'retry',
            deliveryUnavailableReason: 'provider_secret_unavailable',
            mayBroker: true, mayReceiveDirect: false, directMaterialState: 'never_delivered', sessionUsePolicy: 'personal_allowed',
            sourcePresentation: { kind: 'provider', provider: null }, providerModels: [],
        });
        const sentence = t('settingsProviders.errors.keyUnreadableSharedNamed', { connection: 'Work gateway', owner: 'Ada' });
        const [section] = buildTeamCredentialModelPickerSections({ declarationContext: { kind: 'account' }, agentTargetKey,
            teamCredentialResources: [resource], teamCredentialDisplayNames: { gateway: 'Work gateway' }, teamNameById: { studio: 'Studio' },
        });
        expect(section?.options[0]?.description).toBe(sentence);
        expect(resolveNewSessionTeamModelRequirement({
            selection: { kind: 'team_credential_provider_model', teamId: 'studio', resourceId: 'gateway', expectedResourceRevision: 1,
                deliveryMode: 'brokered', agentTargetKey, modelId: 'gpt-5' },
            catalog: { current: true, resources: [resource], resourceStatusByKey: new Map([['studio:gateway', { kind: 'current' }]]), condition: null,
                displayNames: { gateway: 'Work gateway' } },
        })).toMatchObject({ ready: false, reason: sentence, providerErrorCode: 'provider_secret_unavailable' });
    });
});

describe('Team resource refusals without model projections', () => {
    const resource = TeamCredentialResourceCatalogEntryV1Schema.parse({
        id: 'codex-pool', teamId: 'work-team', displayName: { content: { t: 'plain', v: 'Codex pool' }, recipientEnvelope: null, legacyPlaintext: true }, resourceRevision: 1,
        readiness: { kind: 'broker_unavailable' }, recoveryAction: 'source_owner_action',
        mayBroker: true, mayReceiveDirect: false, directMaterialState: 'never_delivered',
        sessionUsePolicy: 'personal_allowed', providerModels: [], sourcePresentation: null,
    });
    const input = {
        declarationContext: { kind: 'account' as const }, agentTargetKey: 'agent:happier.agent.codex/codex',
        nativeModels: [], providerGroups: [], hiddenNativeModelKeys: new Set<string>(),
        providerProjectionAuthoritative: true, teamCredentialResources: [resource], teamCredentialDisplayNames: { [resource.id]: 'Codex pool' },
        teamNameById: { 'work-team': 'Work' }, homeNameByTeamId: { 'work-team': 'This Home' },
    };

    it('keeps the unavailable resource visible with its refusal and owner recovery, without a model selection', () => {
        const sections = buildTeamCredentialModelPickerSections(input);
        expect(sections).toHaveLength(1);
        expect(sections[0]?.options).toHaveLength(1);
        const option = sections[0]?.options[0];
        expect(option).toMatchObject({ value: null, label: 'Codex pool', disabled: true,
            availability: 'unavailable', unavailableReason: resourceShortUnavailableLabel(resource.readiness) });
        expect(option?.onActivate).toBeUndefined();
        expect(option?.description).toContain(t('teams.credentials.errors.brokerUnavailable'));
        expect(option?.description).toContain(t('teams.credentials.recovery.ownerHandoff'));
        expect(option?.accessibilityLabel).toContain(t('teams.credentials.errors.brokerUnavailable'));
    });

    it('names an unreadable resource by its source, never by the word Unavailable', () => {
        const unnamed = TeamCredentialResourceCatalogEntryV1Schema.parse({ ...resource,
            sourcePresentation: { kind: 'connected_service', service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' } } });
        const option = buildTeamCredentialModelPickerSections({
            ...input, teamCredentialResources: [unnamed], teamCredentialDisplayNames: {},
        })[0]?.options[0];
        expect(option?.label).toBe(t('teams.credentials.source.connectedAccount'));
        expect(option?.label).not.toBe(t('common.unavailable'));
    });

    it('opens recovery for the actual resource when the consumer provides it', () => {
        const recovered: typeof resource[] = [];
        const option = buildTeamCredentialModelPickerSections({
            ...input, onRecoverTeamCredentialResource: entry => recovered.push(entry),
        })[0]?.options[0];
        expect(option).toMatchObject({ value: null, disabled: false, availability: 'unavailable' });
        option?.onActivate?.();
        expect(recovered).toEqual([resource]);
    });

    it('keeps an available resource with no models empty', () => {
        const available = TeamCredentialResourceCatalogEntryV1Schema.parse({
            ...resource, readiness: { kind: 'available' }, recoveryAction: null,
            sourcePresentation: { kind: 'provider', provider: {
                identity: { pluginId: 'provider.openai', localId: 'openai' }, definitionRevision: 1,
            } },
        });
        expect(buildTeamCredentialModelPickerSections({ ...input, teamCredentialResources: [available] })).toEqual([]);
    });

    it('omits wrong-Agent resources instead of turning their filtered models into a refusal placeholder', () => {
        const wrongAgent = 'agent:happier.agent.claude/claude';
        const other = TeamCredentialResourceCatalogEntryV1Schema.parse({ ...resource,
            providerModels: [{
                selection: { kind: 'team_credential_provider_model', resourceId: resource.id, teamId: resource.teamId,
                    expectedResourceRevision: resource.resourceRevision, deliveryMode: 'brokered', agentTargetKey: wrongAgent, modelId: 'model' },
                descriptor: { id: 'model', name: 'Other Agent model' },
                application: { agentTargetKey: wrongAgent,
                    implementationIdentity: { pluginId: 'provider.anthropic', localId: 'anthropic' },
                    endpointTemplateId: 'messages', protocol: 'anthropic-messages' },
                sourceRevision: 'source-v1', availability: 'available',
            }],
        });
        expect(buildTeamCredentialModelPickerSections({ ...input, teamCredentialResources: [other] })).toEqual([]);
    });

});
