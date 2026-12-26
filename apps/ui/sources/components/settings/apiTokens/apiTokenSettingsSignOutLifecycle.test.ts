import { describe, expect, it, vi } from 'vitest';

import { Modal } from '@/modal';
import { t } from '@/text';

import { completeApiTokenSettingsSignOutEverywhere } from './apiTokenSettingsSignOutLifecycle';
import { apiTokenSettingsTranslations } from '@/text/translations/apiTokenSettingsTranslations';

describe('completeApiTokenSettingsSignOutEverywhere', () => {
    it('runs the canonical local credential lifecycle exactly once after the Account Action succeeds', async () => {
        const guardAuthorized = vi.fn();
        const signOutEverywhere = vi.fn(async () => true);
        const replace = vi.fn();
        const deleteLocalCredentials = vi.fn();
        const logout = vi.fn(async (options?: Readonly<{ beforeMutation?: () => void | Promise<void> }>) => {
            guardAuthorized();
            await options?.beforeMutation?.();
            deleteLocalCredentials();
            return { kind: 'completed' as const };
        });

        await expect(completeApiTokenSettingsSignOutEverywhere({
            signOutEverywhere,
            logout,
            replace,
        })).resolves.toBe(true);

        expect(signOutEverywhere).toHaveBeenCalledTimes(1);
        expect(logout).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
            localOnly: true, deliberateSignOut: true,
        }));
        expect(replace).toHaveBeenCalledExactlyOnceWith('/');
        expect(guardAuthorized.mock.invocationCallOrder[0]).toBeLessThan(signOutEverywhere.mock.invocationCallOrder[0]!);
        expect(signOutEverywhere.mock.invocationCallOrder[0]).toBeLessThan(replace.mock.invocationCallOrder[0]!);
        expect(replace.mock.invocationCallOrder[0]).toBeLessThan(deleteLocalCredentials.mock.invocationCallOrder[0]!);
    });

    it('keeps the committed result when local credential removal rejects', async () => {
        const alert = vi.spyOn(Modal, 'alert').mockImplementation(() => {});
        try {
            await expect(completeApiTokenSettingsSignOutEverywhere({
                signOutEverywhere: async () => true,
                logout: async options => {
                    await options?.beforeMutation?.();
                    throw new Error('local credential removal failed');
                },
                replace: () => {},
            })).resolves.toBe(true);
            expect(alert).toHaveBeenCalledWith(t('common.success'), t('settingsAccount.deviceSignIns.signOutFailed'));
        } finally {
            alert.mockRestore();
        }
    });

    it('does not mutate local credentials or navigation when the Account Action fails', async () => {
        const deleteLocalCredentials = vi.fn();
        const logout = vi.fn(async (options?: Readonly<{ beforeMutation?: () => void | Promise<void> }>) => {
            await options?.beforeMutation?.();
            deleteLocalCredentials();
            return { kind: 'completed' as const };
        });
        const replace = vi.fn();

        await expect(completeApiTokenSettingsSignOutEverywhere({
            signOutEverywhere: async () => false,
            logout,
            replace,
        })).resolves.toBe(false);

        expect(logout).toHaveBeenCalledTimes(1);
        expect(deleteLocalCredentials).not.toHaveBeenCalled();
        expect(replace).not.toHaveBeenCalled();
    });

    it('states the bounded local-daemon revocation contract explicitly', () => {
        const copy = apiTokenSettingsTranslations.en.settingsApiTokens;
        expect(copy.revoke.body).toContain('up to one minute');
        expect(copy.revokeAll.body).toContain('up to one minute');
        expect(JSON.stringify(copy)).not.toMatch(/\bPATs?\b/);
    });

    it('states the API-token authority and one-time secret guidance truthfully', () => {
        const copy = apiTokenSettingsTranslations.en.settingsApiTokens;
        expect(copy.emptyBody).toContain('trusted scripts and tools perform the automated actions you allow');
        expect(copy.emptyBody).not.toContain('act as you');
        expect(`${copy.create.actionSettingsPrefix} ${copy.create.actionSettingsLink}`)
            .toBe('This token can perform any operation enabled for External API & SDK in your Action settings.');
        expect(copy.reveal.accessibilityAnnouncement).toBe('Copy your token now — it is shown once.');
    });
});
