import { describe, expect, it, vi } from 'vitest';
import {
    PluginConnectedAccountAuthenticationModeV2Schema,
    type PluginConnectedAccountAuthenticationModeV2,
} from '@happier-dev/protocol';

import {
    createConnectedAccountConfigurationOwner,
    parseConnectedAccountConfigurationRecordContent,
    type ConnectedAccountConfigurationRecord,
    type ConnectedAccountConfigurationTarget,
} from '@happier-dev/cli-common/connectedAccounts';

const service = Object.freeze({ pluginId: 'acme.accounts', localId: 'work' });
const account = Object.freeze({ service, accountId: 'account-a' });
const generation = Object.freeze({
    occurrenceId: 'occurrence-7',
    sourceCustody: Object.freeze({
        kind: 'managed' as const,
        immutableGenerationId: 'sha256:artifact-7',
        installSource: 'archive' as const,
    }),
});

function configuredMode(
    scope: 'service' | 'account',
    changeBehavior: 'refresh' | 'reconnect' = 'refresh',
): PluginConnectedAccountAuthenticationModeV2 {
    return PluginConnectedAccountAuthenticationModeV2Schema.parse({
        id: 'oauth',
        kind: 'oauthDeviceCode',
        outcomeReconciliation: 'providerCheck',
        configuration: {
            scope,
            changeBehavior,
            fields: [{
                id: 'endpoint',
                title: 'Endpoint',
                schema: { type: 'string', minLength: 1 },
                required: true,
            }, {
                id: 'audience',
                title: 'Audience',
                schema: { type: 'string', minLength: 1 },
                default: 'default-audience',
            }, {
                id: 'clientSecret',
                title: 'Client secret',
                schema: { type: 'string', minLength: 1 },
                secret: true,
                required: true,
            }],
        },
    });
}

function createHarness(records: readonly Readonly<{
    target: ConnectedAccountConfigurationTarget;
    record: ConnectedAccountConfigurationRecord;
}>[] = [], options?: Readonly<{
    hasSecret?(secretId: string): Promise<boolean>;
    isRuntimeCurrent?(): boolean | Promise<boolean>;
}>) {
    const byTarget = new Map(records.map(({ target, record }) => [JSON.stringify(target), record]));
    const read = vi.fn(async (target: ConnectedAccountConfigurationTarget) => (
        byTarget.get(JSON.stringify(target)) ?? null
    ));
    const replace = vi.fn(async (input: Readonly<{
        target: ConnectedAccountConfigurationTarget;
        expectedRevision: string | null;
        replacement: Omit<ConnectedAccountConfigurationRecord, 'revision'>;
    }>) => {
        const key = JSON.stringify(input.target);
        const current = byTarget.get(key) ?? null;
        if ((current?.revision ?? null) !== input.expectedRevision) {
            return { status: 'conflict' as const };
        }
        const record = Object.freeze({
            ...input.replacement,
            revision: `revision-${byTarget.size + 1}`,
        });
        byTarget.set(key, record);
        return { status: 'committed' as const, record };
    });
    let currentGeneration = true;
    const replaceForControl = vi.fn(async (input: Readonly<{
        target: ConnectedAccountConfigurationTarget;
        expectedRevision: string | null;
        values: ConnectedAccountConfigurationRecord['values'];
        currentSecretRefs: Readonly<Record<string, string>>;
        secretValues: Readonly<Record<string, string>>;
    }>) => {
        const key = JSON.stringify(input.target);
        const current = byTarget.get(key) ?? null;
        if ((current?.revision ?? null) !== input.expectedRevision) {
            return { status: 'conflict' as const };
        }
        const serviceScoped = input.target.kind === 'service';
        const record: ConnectedAccountConfigurationRecord = Object.freeze({
            revision: `revision-${byTarget.size + 1}`,
            values: input.values,
            secretRefs: serviceScoped
                ? Object.freeze({
                    ...input.currentSecretRefs,
                    ...Object.fromEntries(
                        Object.keys(input.secretValues).map((fieldId) => [
                            fieldId,
                            `saved-secret-${fieldId}`,
                        ]),
                    ),
                })
                : input.currentSecretRefs,
            ...(!serviceScoped
                ? {
                    secretValues: Object.freeze({
                        ...input.secretValues,
                    }),
                }
                : {}),
        });
        byTarget.set(key, record);
        return { status: 'committed' as const, record };
    });
    const hasSecret = vi.fn(options?.hasSecret ?? (async (secretId: string) =>
        secretId.startsWith('saved-secret-')));
    const readSecret = vi.fn(async (secretId: string) =>
        secretId === 'saved-secret-1' ? 'super-secret' : null);
    const isRuntimeCurrent = vi.fn(async () => (
        options?.isRuntimeCurrent
            ? await options.isRuntimeCurrent()
            : currentGeneration
    ));
    const owner = createConnectedAccountConfigurationOwner({
        read,
        replace,
        replaceForControl,
        destroyAttempt: vi.fn(async (attemptId) => {
            for (const [key] of byTarget) {
                const target = JSON.parse(key) as ConnectedAccountConfigurationTarget;
                if (target.kind === 'attempt' && target.attemptId === attemptId) byTarget.delete(key);
            }
        }),
        secrets: {
            admit: vi.fn(async () => undefined),
            has: hasSecret,
            read: readSecret,
        },
        isRuntimeCurrent,
    });
    return {
        owner,
        read,
        replace,
        replaceForControl,
        hasSecret,
        readSecret,
        isRuntimeCurrent,
        setGenerationCurrent(value: boolean) {
            currentGeneration = value;
        },
        setRecord(target: ConnectedAccountConfigurationTarget, record: ConnectedAccountConfigurationRecord) {
            byTarget.set(JSON.stringify(target), record);
        },
    };
}

describe('ConnectedAccountConfigurationOwner', () => {
    it('rejects discovered fields absent from the established Account schema before staging', async () => {
        const mode = PluginConnectedAccountAuthenticationModeV2Schema.parse({
            ...configuredMode('account'), kind: 'oauthAuthorizationCode', pkce: 'required',
            callbackUrl: 'https://provider.example/callback',
        });
        const target = { kind: 'attempt' as const, attemptId: 'discovered-attempt', service, modeId: mode.id };
        const record = { revision: 'revision-1', values: { endpoint: 'https://provider.example' },
            secretRefs: {}, secretValues: { clientSecret: 'secret' } };
        const { owner, replace } = createHarness([{ target, record }]);
        const admission = await owner.admit({ intent: 'connect', service, mode, attemptId: target.attemptId, ...generation });
        if (admission.status !== 'ready') throw new Error('Expected Account configuration admission');
        await expect(owner.stageAccountConfiguration({ snapshot: admission.snapshot, replacement: {
            values: { ...record.values, undeclaredAccount: 'account-1' }, secretValues: record.secretValues,
            fields: [{ id: 'undeclaredAccount', title: 'Account', schema: { type: 'string' }, required: true, secret: false }],
        } })).rejects.toMatchObject({ code: 'connected_account_configuration_invalid' });
        expect(replace).not.toHaveBeenCalled();
    });

    it('hides deferred fields only from initial display while preserving their validated values', async () => {
        const mode = PluginConnectedAccountAuthenticationModeV2Schema.parse({
            id: 'browser', kind: 'oauthAuthorizationCode', callbackUrl: 'https://provider.example/callback',
            pkce: 'required', outcomeReconciliation: 'none', postAuthenticationFieldIds: ['accountId'],
            configuration: { scope: 'account', changeBehavior: 'reconnect', fields: [
                { id: 'accountId', title: 'Account', schema: { type: 'string', minLength: 1 } },
                { id: 'clientId', title: 'Client', schema: { type: 'string' } },
            ] },
        });
        if (mode.kind !== 'oauthAuthorizationCode') throw new Error('Expected browser mode');
        const target = { kind: 'attempt' as const, attemptId: 'deferred-attempt', service, modeId: mode.id };
        const record = { revision: 'revision-1', values: { accountId: 'established', clientId: 'own-client' }, secretRefs: {} };
        const accountTarget = { kind: 'account' as const, account, modeId: mode.id };
        const { owner } = createHarness([{ target, record }, { target: accountTarget, record }]);
        const initial = await owner.inspect({ target, mode, ...generation });
        expect(initial.mode.configuration?.fields.map(field => field.id)).toEqual(['clientId']);
        expect(PluginConnectedAccountAuthenticationModeV2Schema.safeParse(initial.mode).success).toBe(true);
        expect(initial.values).toEqual(record.values);
        const established = await owner.inspect({ target: accountTarget, mode, ...generation });
        expect(established.mode.configuration?.fields.map(field => field.id)).toEqual(['accountId', 'clientId']);
        const resumed = await owner.inspect({ target, mode: { ...mode, postAuthenticationFieldIds: [] }, ...generation });
        expect(resumed.mode.configuration?.fields.map(field => field.id)).toEqual(['accountId', 'clientId']);
    });

    it('admits and restores an attempt with only deferred fields until stored configuration replaces its basis', async () => {
        const mode = PluginConnectedAccountAuthenticationModeV2Schema.parse({
            id: 'browser', kind: 'oauthAuthorizationCode', pkce: 'required', outcomeReconciliation: 'none',
            postAuthenticationFieldIds: ['accountId'],
            configuration: { scope: 'account', changeBehavior: 'reconnect', fields: [
                { id: 'accountId', title: 'Account', schema: { type: 'string' } },
            ] },
        });
        const target = { kind: 'attempt' as const, attemptId: 'deferred-attempt', service, modeId: mode.id };
        const { owner, setRecord } = createHarness([]);
        const input = { intent: 'connect' as const, service, mode, attemptId: target.attemptId, ...generation };

        const view = await owner.inspect({ target, mode, ...generation });
        expect(view).toMatchObject({ status: 'ready', revision: null });
        expect(PluginConnectedAccountAuthenticationModeV2Schema.safeParse(view.mode).success).toBe(true);
        const admitted = await owner.admit(input);
        if (admitted.status !== 'ready') throw new Error(`Unexpected admission: ${admitted.status}`);
        const restore = () => owner.admit({ ...input, expectedConfigurationRevision: admitted.snapshot.revision });
        await expect(restore()).resolves.toMatchObject({ status: 'ready' });
        await expect(owner.isCurrent(admitted.snapshot)).resolves.toBe(true);

        setRecord(target, { revision: 'picked-account', values: { accountId: 'selected' }, secretRefs: {} });
        await expect(restore()).resolves.toMatchObject({ status: 'conflict', code: 'connected_account_configuration_changed' });
        await expect(owner.isCurrent(admitted.snapshot)).resolves.toBe(false);
    });

    it.each([false, true])('resolves Home client configuration once per owner operation (configured=%s)', async (configured) => {
        const mode = PluginConnectedAccountAuthenticationModeV2Schema.parse({
            id: 'browser', kind: 'oauthAuthorizationCode', callbackUrl: 'https://provider.example/callback',
            pkce: 'required', outcomeReconciliation: 'none',
            clientConfiguration: { clientIdFieldId: 'clientId', scopesFieldId: 'registeredScopes' },
            configuration: { scope: 'account', changeBehavior: 'reconnect', fields: [
                { id: 'accountId', title: 'Account ID', schema: { type: 'string', minLength: 1 }, required: true },
                { id: 'clientId', title: 'Client ID', schema: { type: 'string', minLength: 1 },
                    presentation: { advanced: true, control: 'text', placeholder: 'Own client' } },
                { id: 'registeredScopes', title: 'Scopes', schema: { type: 'string', minLength: 1 } },
            ] },
        });
        const target = { kind: 'attempt' as const, attemptId: 'attempt-client', service, modeId: mode.id };
        let selected = configured ? { clientId: 'home-client', scopes: ['read'] } : null;
        const readPublicOAuthClient = vi.fn(async () => selected);
        let record: ConnectedAccountConfigurationRecord = { revision: 'revision-1', values: { accountId: 'acct' }, secretRefs: {} };
        // Home metadata and persisted configuration are genuine external boundaries.
        const owner = createConnectedAccountConfigurationOwner({
            read: async () => record, readPublicOAuthClient,
            replace: async input => ({ status: 'committed', record: record = { ...input.replacement, revision: 'revision-2' } }),
            destroyAttempt: async () => {}, isRuntimeCurrent: () => true,
            secrets: { has: async () => false, read: async () => null, admit: async () => undefined },
        });
        const view = await owner.inspect({ target, mode, ...generation });
        expect(readPublicOAuthClient).toHaveBeenCalledTimes(1);
        expect(view.missingFieldIds).toEqual(configured ? [] : ['clientId', 'registeredScopes']);
        expect(PluginConnectedAccountAuthenticationModeV2Schema.safeParse(view.mode).success).toBe(true);
        expect(view.mode.configuration?.fields.filter(field => field.id !== 'accountId').map(field => ({
            required: field.required, advanced: field.presentation?.advanced,
        }))).toEqual([{ required: !configured, advanced: configured ? true : undefined }, { required: !configured, advanced: configured ? true : undefined }]);
        expect(view.mode.configuration?.fields.find(field => field.id === 'clientId')?.presentation).toEqual({
            control: 'text', placeholder: 'Own client', ...(configured ? { advanced: true } : {}),
        });
        const admission = await owner.admit({ intent: 'connect', service, mode, attemptId: target.attemptId, ...generation });
        expect(readPublicOAuthClient).toHaveBeenCalledTimes(2);
        expect(admission.status).toBe(configured ? 'ready' : 'configurationRequired');
        const values = { accountId: 'acct', clientId: 'own-client', registeredScopes: 'write' };
        const replaced = await owner.replaceForControl({ target, mode, expectedRevision: 'revision-1', values, secretValues: {}, ...generation });
        expect(readPublicOAuthClient).toHaveBeenCalledTimes(3);
        expect(replaced.status).toBe('committed');
        if (replaced.status !== 'committed') throw new Error('Expected configuration commit');
        expect(replaced.configuration.values).toEqual(values);
        expect(replaced.configuration.mode).toEqual(view.mode);
        selected = { clientId: 'changed-home-client', scopes: ['other'] };
        await expect(replaced.snapshot.getPublicOAuthClient?.()).resolves.toEqual(configured ? { clientId: 'home-client', scopes: ['read'] } : null);
        expect(readPublicOAuthClient).toHaveBeenCalledTimes(3);
    });

    it('stages validated account configuration after the admitted manual draft is consumed without writing it early', async () => {
        const mode = configuredMode('account');
        const hostService = { pluginId: 'happier', localId: 'mcp-sign-in' };
        const target = { kind: 'attempt' as const, attemptId: 'host-attempt', service: hostService, modeId: mode.id };
        const record = { revision: 'revision-host', values: { endpoint: 'https://old.example.test' }, secretRefs: {}, secretValues: { clientSecret: 'old-secret' } };
        const harness = createHarness([{ target, record }]);
        const admission = await harness.owner.admit({
            intent: 'connect', service: hostService, mode, attemptId: target.attemptId,
            occurrenceId: 'host-occurrence', sourceCustody: { kind: 'host' },
        });
        if (admission.status !== 'ready') throw new Error('Expected host configuration admission');
        const replacement = { values: { endpoint: 'https://new.example.test' }, secretValues: { clientSecret: 'new-secret' } };
        await expect(harness.owner.stageAccountConfiguration({ snapshot: admission.snapshot, replacement }))
            .resolves.toMatchObject({ values: { endpoint: 'https://new.example.test', audience: 'default-audience' }, secretValues: { clientSecret: 'new-secret' } });
        expect(harness.replace).not.toHaveBeenCalled();
        await expect(harness.owner.stageAccountConfiguration({ snapshot: admission.snapshot, replacement: { values: { endpoint: 42 }, secretValues: replacement.secretValues } }))
            .rejects.toMatchObject({ code: 'connected_account_configuration_invalid' });
        // Submission consumes the persisted manual draft before provider work.
        // Its admitted configuration remains the basis of the existing attempt.
        harness.read.mockResolvedValue(null);
        await expect(harness.owner.stageAccountConfiguration({ snapshot: admission.snapshot, replacement }))
            .resolves.toMatchObject({ values: { endpoint: 'https://new.example.test', audience: 'default-audience' }, secretValues: { clientSecret: 'new-secret' } });
    });

    it('accepts schema-valid nested objects without imposing a duplicate field budget', () => {
        const nested = Object.fromEntries(
            Array.from({ length: 65 }, (_value, index) => [`field-${index}`, index]),
        );

        expect(parseConnectedAccountConfigurationRecordContent({
            values: { nested },
            secretRefs: {},
        }, 'revision-nested')).toMatchObject({
            values: { nested },
            secretRefs: {},
        });
    });

    it('accepts every field declared by the configuration schema without a private host field budget', async () => {
        const fields = Array.from({ length: 65 }, (_value, index) => ({
            id: `field${index}`,
            title: `Field ${index}`,
            schema: { type: 'string' as const },
            required: true,
        }));
        const values = Object.fromEntries(fields.map((field) => [field.id, field.id]));
        const mode = PluginConnectedAccountAuthenticationModeV2Schema.parse({
            ...configuredMode('service'),
            configuration: {
                scope: 'service',
                changeBehavior: 'refresh',
                fields,
            },
        });
        const target = Object.freeze({
            kind: 'service' as const,
            service,
            modeId: mode.id,
        });
        const harness = createHarness([{
            target,
            record: {
                revision: 'revision-wide',
                values,
                secretRefs: {},
            },
        }]);

        await expect(harness.owner.inspect({
            target,
            mode,
            ...generation,
        })).resolves.toMatchObject({
            status: 'ready',
            values,
        });
    });

    it('inspects normalized readiness without exposing secret refs and binds explicit secret replacements', async () => {
        const target = Object.freeze({
            kind: 'service' as const,
            service,
            modeId: 'oauth',
        });
        const harness = createHarness([{
            target,
            record: {
                revision: 'revision-current',
                values: { endpoint: 'https://old.example.test' },
                secretRefs: { clientSecret: 'saved-secret-1' },
            },
        }]);
        const mode = configuredMode('service');

        await expect(harness.owner.inspect({
            target,
            mode,
            ...generation,
        })).resolves.toEqual({
            mode,
            status: 'ready',
            revision: 'revision-current',
            values: {
                endpoint: 'https://old.example.test',
                audience: 'default-audience',
            },
            configuredSecretFieldIds: ['clientSecret'],
            missingFieldIds: [],
        });

        await expect(harness.owner.replaceForControl({
            target,
            mode,
            expectedRevision: 'revision-current',
            values: {
                endpoint: 'https://new.example.test',
                audience: 'custom-audience',
            },
            secretValues: { clientSecret: 'replacement-secret' },
            ...generation,
        })).resolves.toMatchObject({
            status: 'committed',
            snapshot: {
                target,
                values: {
                    endpoint: 'https://new.example.test',
                    audience: 'custom-audience',
                },
            },
            configuration: {
                status: 'ready',
                revision: expect.any(String),
                values: {
                    endpoint: 'https://new.example.test',
                    audience: 'custom-audience',
                },
                configuredSecretFieldIds: ['clientSecret'],
                missingFieldIds: [],
            },
        });
        expect(harness.replaceForControl).toHaveBeenCalledWith(expect.objectContaining({
            target,
            currentSecretRefs: { clientSecret: 'saved-secret-1' },
            secretValues: { clientSecret: 'replacement-secret' },
            values: {
                endpoint: 'https://new.example.test',
                audience: 'custom-audience',
            },
        }));
        expect(harness.replace).not.toHaveBeenCalled();
    });

    it('returns the exact missing service fields without allocating attempt-local state', async () => {
        const harness = createHarness();

        await expect(harness.owner.admit({
            intent: 'connect',
            service,
            mode: configuredMode('service'),
            ...generation,
        })).resolves.toEqual({
            status: 'configurationRequired',
            target: { kind: 'service', service, modeId: 'oauth' },
            missingFieldIds: ['clientSecret', 'endpoint'],
        });
        expect(harness.read).toHaveBeenCalledWith({
            kind: 'service',
            service,
            modeId: 'oauth',
        });
    });

    it('loads one validated service snapshot, applies defaults, and fences secret reads when its record changes', async () => {
        const target = Object.freeze({
            kind: 'service' as const,
            service,
            modeId: 'oauth',
        });
        const harness = createHarness([{
            target,
            record: {
                revision: 'revision-7',
                values: { endpoint: 'https://api.example.test' },
                secretRefs: { clientSecret: 'saved-secret-1' },
            },
        }]);

        const admission = await harness.owner.admit({
            intent: 'connect',
            service,
            mode: configuredMode('service'),
            expectedConfigurationRevision: 'revision-7',
            ...generation,
        });
        expect(admission).toMatchObject({
            status: 'ready',
            snapshot: {
                target,
                revision: 'revision-7',
                values: {
                    endpoint: 'https://api.example.test',
                    audience: 'default-audience',
                },
            },
        });
        if (admission.status !== 'ready') throw new Error('Expected ready admission');
        await expect(admission.snapshot.getSecret('clientSecret')).resolves.toBe('super-secret');
        await expect(admission.snapshot.getSecret('endpoint')).rejects.toMatchObject({
            code: 'connected_account_configuration_secret_field_invalid',
        });

        harness.read.mockRejectedValueOnce(new Error('configuration transport offline'));
        await expect(harness.owner.isCurrent(admission.snapshot)).rejects.toMatchObject({
            code: 'connected_account_configuration_unavailable',
        });
        expect(harness.owner.currentnessSignal(admission.snapshot).aborted).toBe(false);
        await expect(harness.owner.isCurrent(admission.snapshot)).resolves.toBe(true);

        harness.setGenerationCurrent(false);
        await expect(harness.owner.isCurrent(admission.snapshot)).resolves.toBe(true);
        await expect(admission.snapshot.getSecret('clientSecret')).resolves.toBe('super-secret');
        harness.setRecord(target, {
            revision: 'revision-8',
            values: { endpoint: 'https://api.example.test' },
            secretRefs: { clientSecret: 'saved-secret-1' },
        });
        await expect(admission.snapshot.getSecret('clientSecret')).rejects.toMatchObject({
            code: 'connected_account_configuration_stale',
        });
        await expect(harness.owner.isCurrent(admission.snapshot)).resolves.toBe(false);
    });

    it('deep-snapshots nested configuration data instead of retaining mutable persistence objects', async () => {
        const mode = PluginConnectedAccountAuthenticationModeV2Schema.parse({
            id: 'oauth',
            kind: 'oauthDeviceCode',
            outcomeReconciliation: 'none',
            configuration: {
                scope: 'service',
                changeBehavior: 'refresh',
                fields: [{
                    id: 'metadata',
                    title: 'Metadata',
                    schema: {
                        type: 'object',
                        properties: {
                            labels: { type: 'array', items: { type: 'string' } },
                        },
                        required: ['labels'],
                        additionalProperties: false,
                    },
                    required: true,
                }],
            },
        });
        const target = Object.freeze({ kind: 'service' as const, service, modeId: 'oauth' });
        const labels = ['alpha'];
        const metadata = { labels };
        const harness = createHarness([{
            target,
            record: {
                revision: 'revision-nested',
                values: { metadata },
                secretRefs: {},
            },
        }]);
        const admission = await harness.owner.admit({
            intent: 'connect',
            service,
            mode,
            ...generation,
        });
        if (admission.status !== 'ready') throw new Error('Expected ready admission');

        labels.push('mutated');
        expect(admission.snapshot.values).toEqual({
            metadata: { labels: ['alpha'] },
        });
        expect(Object.isFrozen(admission.snapshot.values.metadata)).toBe(true);
        expect(Object.isFrozen((admission.snapshot.values.metadata as { labels: string[] }).labels)).toBe(true);
    });

    it('fails closed for invalid defaults and dangling optional secret references', async () => {
        const invalidDefaultMode = PluginConnectedAccountAuthenticationModeV2Schema.parse({
            id: 'oauth',
            kind: 'oauthDeviceCode',
            outcomeReconciliation: 'none',
            configuration: {
                scope: 'service',
                changeBehavior: 'refresh',
                fields: [{
                    id: 'endpoint',
                    title: 'Endpoint',
                    schema: { type: 'string', minLength: 1 },
                    default: '',
                }],
            },
        });
        const target = Object.freeze({ kind: 'service' as const, service, modeId: 'oauth' });
        const invalidDefault = createHarness([{
            target,
            record: { revision: 'revision-1', values: {}, secretRefs: {} },
        }]);
        await expect(invalidDefault.owner.admit({
            intent: 'connect',
            service,
            mode: invalidDefaultMode,
            ...generation,
        })).rejects.toMatchObject({ code: 'connected_account_configuration_invalid' });

        const dangling = createHarness([{
            target,
            record: {
                revision: 'revision-2',
                values: {
                    endpoint: 'https://api.example.test',
                },
                secretRefs: {
                    clientSecret: 'saved-secret-1',
                    backupSecret: 'missing-secret',
                },
            },
        }]);
        const configuredServiceMode = configuredMode('service');
        if (!('configuration' in configuredServiceMode) || !configuredServiceMode.configuration) {
            throw new Error('Expected a configurable authentication mode');
        }
        const modeWithOptionalSecret = PluginConnectedAccountAuthenticationModeV2Schema.parse({
            ...configuredServiceMode,
            configuration: {
                ...configuredServiceMode.configuration,
                fields: [
                    ...configuredServiceMode.configuration!.fields,
                    {
                        id: 'backupSecret',
                        title: 'Backup secret',
                        schema: { type: 'string', minLength: 1 },
                        secret: true,
                    },
                ],
            },
        });
        await expect(dangling.owner.admit({
            intent: 'connect',
            service,
            mode: modeWithOptionalSecret,
            ...generation,
        })).rejects.toMatchObject({ code: 'connected_account_configuration_invalid' });
    });

    it('uses only an attempt target for first-connect account configuration', async () => {
        const target = Object.freeze({
            kind: 'attempt' as const,
            attemptId: 'attempt-1',
            service,
            modeId: 'oauth',
        });
        const harness = createHarness([{
            target,
            record: {
                revision: 'attempt-revision-1',
                values: { endpoint: 'https://api.example.test' },
                secretRefs: {},
                secretValues: { clientSecret: 'attempt-inline-secret' },
            },
        }]);

        await expect(harness.owner.admit({
            intent: 'connect',
            service,
            attemptId: 'attempt-1',
            mode: configuredMode('account'),
            ...generation,
        })).resolves.toMatchObject({
            status: 'ready',
            snapshot: { target },
            stagedAccountConfigurationContent: {
                values: {
                    endpoint: 'https://api.example.test',
                    audience: 'default-audience',
                },
                secretRefs: {},
                secretValues: { clientSecret: 'attempt-inline-secret' },
            },
        });
    });

    it('settles account and attempt secret bytes through their canonical record writer without global SavedSecrets', async () => {
        const targets = [
            Object.freeze({
                kind: 'account' as const,
                account,
                modeId: 'oauth',
            }),
            Object.freeze({
                kind: 'attempt' as const,
                attemptId: 'attempt-inline',
                service,
                modeId: 'oauth',
            }),
        ];

        for (const target of targets) {
            const harness = createHarness();
            const result = await harness.owner.replaceForControl({
                target,
                mode: configuredMode('account'),
                expectedRevision: null,
                values: { endpoint: 'https://api.example.test' },
                secretValues: { clientSecret: `inline-${target.kind}` },
                ...generation,
            });
            expect(result).toMatchObject({
                status: 'committed',
                snapshot: { target },
            });
            expect(harness.replace).toHaveBeenCalledWith(
                expect.objectContaining({
                    target,
                    replacement: {
                        values: {
                            endpoint: 'https://api.example.test',
                            audience: 'default-audience',
                        },
                        secretRefs: {},
                        secretValues: {
                            clientSecret: `inline-${target.kind}`,
                        },
                    },
                }),
            );
            expect(harness.replaceForControl).not.toHaveBeenCalled();
            expect(harness.hasSecret).not.toHaveBeenCalled();
            expect(harness.readSecret).not.toHaveBeenCalled();
            if (result.status !== 'committed') {
                throw new Error('Expected committed inline configuration');
            }
            await expect(result.snapshot.getSecret('clientSecret'))
                .resolves.toBe(`inline-${target.kind}`);
            expect(harness.readSecret).not.toHaveBeenCalled();

            const admission = await harness.owner.admit({
                intent: target.kind === 'account' ? 'reconnect' : 'connect',
                service,
                ...(target.kind === 'account'
                    ? { account }
                    : { attemptId: target.attemptId }),
                mode: configuredMode('account'),
                ...generation,
            });
            expect(admission).toMatchObject({
                status: 'ready',
                ...(target.kind === 'attempt'
                    ? {
                        stagedAccountConfigurationContent: {
                            secretRefs: {},
                            secretValues: {
                                clientSecret: 'inline-attempt',
                            },
                        },
                    }
                    : {}),
            });
            const edited = await harness.owner.replaceForControl({
                target, mode: configuredMode('account'), expectedRevision: result.snapshot.revision,
                values: { endpoint: 'https://edited.example.test' }, secretValues: {}, ...generation,
            });
            expect(edited).toMatchObject({ status: 'committed', configuration: { values: { endpoint: 'https://edited.example.test' } } });
            if (edited.status !== 'committed') throw new Error('Expected configuration edit');
            await expect(edited.snapshot.getSecret('clientSecret')).resolves.toBe(`inline-${target.kind}`);
            expect(harness.readSecret).not.toHaveBeenCalled();
        }
    });

    it('rejects account and attempt SavedSecret references before consulting Account Settings', async () => {
        const targets = [
            Object.freeze({
                kind: 'account' as const,
                account,
                modeId: 'oauth',
            }),
            Object.freeze({
                kind: 'attempt' as const,
                attemptId: 'attempt-ref-invalid',
                service,
                modeId: 'oauth',
            }),
        ];
        for (const target of targets) {
            const harness = createHarness([{
                target,
                record: {
                    revision: `revision-${target.kind}`,
                    values: { endpoint: 'https://api.example.test' },
                    secretRefs: { clientSecret: 'saved-secret-1' },
                },
            }]);
            await expect(harness.owner.inspect({
                target,
                mode: configuredMode('account'),
                ...generation,
            })).rejects.toMatchObject({
                code: 'connected_account_configuration_invalid',
            });
            expect(harness.hasSecret).not.toHaveBeenCalled();
            expect(harness.readSecret).not.toHaveBeenCalled();
        }
    });

    it('rejects inline bytes returned from service persistence', async () => {
        const target = Object.freeze({
            kind: 'service' as const,
            service,
            modeId: 'oauth',
        });
        const harness = createHarness([{
            target,
            record: {
                revision: 'revision-service-inline-invalid',
                values: { endpoint: 'https://api.example.test' },
                secretRefs: {},
                secretValues: { clientSecret: 'inline-service-secret' },
            },
        }]);

        await expect(harness.owner.inspect({
            target,
            mode: configuredMode('service'),
            ...generation,
        })).rejects.toMatchObject({
            code: 'connected_account_configuration_invalid',
        });
        expect(harness.hasSecret).not.toHaveBeenCalled();
        expect(harness.readSecret).not.toHaveBeenCalled();
    });

    it('loads reconnect configuration from the exact account and rejects an expected-revision mismatch', async () => {
        const target = Object.freeze({
            kind: 'account' as const,
            account,
            modeId: 'oauth',
        });
        const harness = createHarness([{
            target,
            record: {
                revision: 'revision-8',
                values: { endpoint: 'https://api.example.test' },
                secretRefs: {},
                secretValues: { clientSecret: 'account-inline-secret' },
            },
        }]);

        await expect(harness.owner.admit({
            intent: 'reconnect',
            service,
            account,
            mode: configuredMode('account'),
            expectedConfigurationRevision: 'revision-old',
            ...generation,
        })).resolves.toEqual({
            status: 'conflict',
            code: 'connected_account_configuration_changed',
        });
        expect(harness.read).toHaveBeenCalledWith(target);
    });

    it('rejects exact-account admission when its revision changes after the awaited record read', async () => {
        const target = Object.freeze({
            kind: 'account' as const,
            account,
            modeId: 'oauth',
        });
        let generationCheckCount = 0;
        let finishPostReadCheck!: () => void;
        const postReadCheck = new Promise<void>((resolve) => {
            finishPostReadCheck = resolve;
        });
        const harness = createHarness([{
            target,
            record: {
                revision: 'revision-before',
                values: { endpoint: 'https://old.example.test' },
                secretRefs: {},
                secretValues: { clientSecret: 'account-inline-secret' },
            },
        }], {
            isRuntimeCurrent: async () => {
                generationCheckCount += 1;
                if (generationCheckCount === 2) await postReadCheck;
                return true;
            },
        });

        const admission = harness.owner.admit({
            intent: 'reconnect',
            service,
            account,
            mode: configuredMode('account'),
            expectedConfigurationRevision: 'revision-before',
            ...generation,
        });
        await vi.waitFor(() => {
            expect(harness.read).toHaveBeenCalledWith(target);
            expect(harness.isRuntimeCurrent).toHaveBeenCalledTimes(2);
        });
        harness.setRecord(target, {
            revision: 'revision-after',
            values: { endpoint: 'https://new.example.test' },
            secretRefs: {},
            secretValues: { clientSecret: 'account-inline-secret' },
        });
        finishPostReadCheck();

        await expect(admission).resolves.toEqual({
            status: 'conflict',
            code: 'connected_account_configuration_changed',
        });
    });

    it('rejects undeclared, secret/plain-swapped, and schema-invalid replacement fields before CAS', async () => {
        const harness = createHarness();
        const target = Object.freeze({
            kind: 'service' as const,
            service,
            modeId: 'oauth',
        });

        for (const replacement of [{
            values: { endpoint: 'https://api.example.test', extra: true },
            secretRefs: { clientSecret: 'saved-secret-1' },
        }, {
            values: { endpoint: 'https://api.example.test', clientSecret: 'plaintext' },
            secretRefs: {},
        }, {
            values: { endpoint: '' },
            secretRefs: { clientSecret: 'saved-secret-1' },
        }]) {
            await expect(harness.owner.replace({
                target,
                mode: configuredMode('service'),
                expectedRevision: null,
                replacement,
                ...generation,
            })).rejects.toMatchObject({
                code: 'connected_account_configuration_invalid',
            });
        }
        expect(harness.replace).not.toHaveBeenCalled();
    });

    it.each([
        ['service', 'not an origin'],
        ['service', 'http://api.example.test'],
        ['service', 'https://user:secret@api.example.test'],
        ['service', 'https://api.example.test/v1'],
        ['account', 'not an origin'],
        ['account', 'http://api.example.test'],
        ['account', 'https://user:secret@api.example.test'],
        ['account', 'https://api.example.test/v1'],
    ] as const)(
        'rejects %s-scoped semantic Connected Account origin %s before configuration CAS',
        async (scope, origin) => {
        const harness = createHarness();
        const target: ConnectedAccountConfigurationTarget = scope === 'service'
            ? Object.freeze({
                kind: 'service' as const,
                service,
                modeId: 'oauth',
            })
            : Object.freeze({
                kind: 'account' as const,
                account,
                modeId: 'oauth',
            });
        const mode = PluginConnectedAccountAuthenticationModeV2Schema.parse({
            id: 'oauth',
            kind: 'oauthDeviceCode',
            outcomeReconciliation: 'none',
            configuration: {
                scope,
                changeBehavior: 'reconnect',
                fields: [{
                    id: 'api-origin',
                    title: 'API origin',
                    schema: { type: 'string', minLength: 1 },
                    semantic: 'connectedAccountOrigin',
                    required: true,
                }],
            },
        });

        await expect(harness.owner.replaceForControl({
            target,
            mode,
            expectedRevision: null,
            values: { 'api-origin': origin },
            secretValues: {},
            ...generation,
        })).rejects.toMatchObject({
            code: 'connected_account_configuration_invalid',
        });
        expect(harness.replaceForControl).not.toHaveBeenCalled();
        await expect(harness.owner.inspect({
            target,
            mode,
            ...generation,
        })).resolves.toMatchObject({
            status: 'configurationRequired',
            revision: null,
            values: {},
        });
    });

    it('commits a full replacement under exact CAS without assigning runtime consequence ownership to persistence', async () => {
        const harness = createHarness();
        const target = Object.freeze({
            kind: 'service' as const,
            service,
            modeId: 'oauth',
        });

        await expect(harness.owner.replace({
            target,
            mode: configuredMode('service', 'reconnect'),
            expectedRevision: null,
            replacement: {
                values: { endpoint: 'https://api.example.test' },
                secretRefs: { clientSecret: 'saved-secret-1' },
            },
            ...generation,
        })).resolves.toMatchObject({
            status: 'committed',
            snapshot: {
                target,
                revision: 'revision-1',
            },
        });
        expect(harness.replace).toHaveBeenCalledOnce();
        expect(harness.replace).toHaveBeenCalledWith(expect.objectContaining({
            target,
        }));
        expect(harness.replace.mock.calls[0]![0]).not.toHaveProperty('consequence');
    });

    it('revokes only the exact configured snapshot after its replacement commits', async () => {
        const otherService = Object.freeze({ pluginId: 'acme.accounts', localId: 'personal' });
        const target = Object.freeze({ kind: 'service' as const, service, modeId: 'oauth' });
        const unrelatedTarget = Object.freeze({
            kind: 'service' as const,
            service: otherService,
            modeId: 'oauth',
        });
        const harness = createHarness([{
            target,
            record: {
                revision: 'revision-work-1',
                values: { endpoint: 'https://work.example.test' },
                secretRefs: { clientSecret: 'saved-secret-work' },
            },
        }, {
            target: unrelatedTarget,
            record: {
                revision: 'revision-personal-1',
                values: { endpoint: 'https://personal.example.test' },
                secretRefs: { clientSecret: 'saved-secret-personal' },
            },
        }]);
        const mode = configuredMode('service');
        const admitted = await harness.owner.admit({
            intent: 'connect',
            service,
            mode,
            ...generation,
        });
        const unrelated = await harness.owner.admit({
            intent: 'connect',
            service: otherService,
            mode,
            ...generation,
        });
        if (admitted.status !== 'ready') throw new Error('Expected configured snapshot');
        if (unrelated.status !== 'ready') throw new Error('Expected unrelated configured snapshot');
        const signal = harness.owner.currentnessSignal(admitted.snapshot);
        const unrelatedSignal = harness.owner.currentnessSignal(unrelated.snapshot);

        const replacement = await harness.owner.replaceForControl({
            target,
            mode,
            expectedRevision: 'revision-work-1',
            values: { endpoint: 'https://next-work.example.test' },
            secretValues: { clientSecret: 'replacement-secret' },
            ...generation,
        });
        if (replacement.status !== 'committed') throw new Error('Expected configuration replacement');

        expect(signal.aborted).toBe(true);
        expect(unrelatedSignal.aborted).toBe(false);
        expect(harness.owner.currentnessSignal(replacement.snapshot).aborted).toBe(false);
    });

    it('does not create a meaningless persistence record for a mode without configuration', async () => {
        const harness = createHarness();
        const mode = PluginConnectedAccountAuthenticationModeV2Schema.parse({
            id: 'manual',
            kind: 'manual',
            outcomeReconciliation: 'none',
            fields: [{
                id: 'token',
                title: 'Token',
                schema: { type: 'string' },
                secret: true,
            }],
        });

        await expect(harness.owner.replace({
            target: { kind: 'service', service, modeId: 'manual' },
            mode,
            expectedRevision: null,
            replacement: { values: {}, secretRefs: {} },
            ...generation,
        })).rejects.toMatchObject({ code: 'connected_account_configuration_invalid' });
        expect(harness.replace).not.toHaveBeenCalled();
        const admission = await harness.owner.admit({ intent: 'connect', service, mode, ...generation });
        if (admission.status !== 'ready') throw new Error('Expected a mode without configuration to be ready');
        await expect(harness.owner.inspect({
            target: { kind: 'account', account, modeId: mode.id }, mode, ...generation,
        })).resolves.toMatchObject({ status: 'ready', revision: null, values: {},
            configuredSecretFieldIds: [], missingFieldIds: [] });
        harness.setRecord({ kind: 'service', service, modeId: mode.id }, {
            revision: 'irrelevant-record', values: {}, secretRefs: {},
        });
        await expect(harness.owner.isCurrent(admission.snapshot)).resolves.toBe(true);
    });

    it('does not admit a record-absence snapshot even when every declared configuration field is optional', async () => {
        const mode = PluginConnectedAccountAuthenticationModeV2Schema.parse({
            id: 'manual', kind: 'manual', outcomeReconciliation: 'none',
            fields: [{ id: 'token', title: 'Token', schema: { type: 'string' }, secret: true }],
            configuration: {
                scope: 'service', changeBehavior: 'reconnect',
                fields: [{ id: 'audience', title: 'Audience', schema: { type: 'string' }, required: false }],
            },
        });
        const harness = createHarness();
        await expect(harness.owner.admit({ intent: 'connect', service, mode, ...generation })).resolves.toMatchObject({
            status: 'configurationRequired', missingFieldIds: [],
        });
    });
});
