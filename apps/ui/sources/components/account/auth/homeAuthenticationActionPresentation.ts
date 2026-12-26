import type { HomeAuthenticationExecution } from '@/auth/capabilities/authMethodCapabilities';
import type { HomeAuthEntryRefusal } from '@/auth/entry/authEntryClient';
import { authProviderRegistry, getAuthProvider, normalizeProviderId } from '@/auth/providers/registry';
import type { AuthEntryProviderPresentationV1 } from '@happier-dev/protocol/auth/entry';
import { asIconName } from '@/components/ui/icons/asIconName';
import type { IconName } from '@/components/ui/icons/Icon';
import { t } from '@/text';

import type { ExactSavedHomeAuthenticationCatalog } from './useExactSavedHomeAuthenticationCatalog';

export type HomeAuthenticationActionPresentation = Readonly<{
    /** Stable per-execution suffix used for test IDs. */
    slug: string;
    title: string;
    /**
     * What choosing this way does, in one sentence. Sibling cards on an entry surface each
     * say something different, so the Home's name is never what describes a method.
     * Absent when the title already says everything (an external provider).
     */
    description?: string;
    browserChoice?: string;
    iconName: IconName;
}>;

export type HomeAuthenticationCertificate = Readonly<{ label: string; browserAvailable: boolean }>;

/** Short names for the sign-in chooser and Home policies. Only external providers name themselves. */
export function homeSignInMethodTitle(id: string, displayName?: string): string {
    switch (id) {
        case 'key_challenge': return t('addFlows.signInKeyTitle');
        case 'email_password': return t('addFlows.signInEmailTitle');
        case 'mtls': return t('addFlows.signInCertificateTitle');
        default: return displayName ?? id;
    }
}

export function describeHomeAuthEntryRefusal(refusal: HomeAuthEntryRefusal): Readonly<{ title: string; reason?: string }> {
    switch (refusal.reason) {
        case 'authentication_policy_unavailable':
            return { title: t('welcome.homeSignInPolicyUnavailableTitle'), reason: t('identityAdministration.providerContactAdmin') };
        case 'entry_not_available':
            return { title: t('welcome.homeSignInRefusedTitle'), reason: t('identityAdministration.providerContactAdmin') };
        case 'client_update_required':
            return { title: t('welcome.homeSignInClientUpdateTitle') };
        case 'not_account_service':
            return { title: t('welcome.signInServiceUnsupportedTitle') };
    }
}

/** Why a saved Home offers no way in right now, and whether asking it again can help. */
export function describeUnavailableSavedHomeSignIn(
    catalog: Pick<ExactSavedHomeAuthenticationCatalog, 'state' | 'incompatible' | 'differentHome' | 'refusal'>,
    home: Readonly<{ label: string; inSentence?: string }>,
): Readonly<{ title: string; reason?: string; canRetry: boolean }> {
    if (catalog.refusal) return { ...describeHomeAuthEntryRefusal(catalog.refusal), canRetry: false };
    if (catalog.state === 'ready') return { title: t('welcome.signInServiceMethodlessTitle'), reason: home.label, canRetry: true };
    if (catalog.differentHome) {
        return { title: t('connectionStatus.summary.unavailable'), reason: t('errors.homeIdentityMismatch', { home: home.label }), canRetry: false };
    }
    // "We can't connect to this Home" names it mid-sentence; the incompatible body opens with it.
    return catalog.incompatible
        ? { title: t('welcome.serverIncompatibleTitle'), reason: t('welcome.serverIncompatibleBody', { serverUrl: home.label }), canRetry: true }
        : { title: t('welcome.serverUnavailableTitle'), reason: t('welcome.serverUnavailableBody', { serverUrl: home.inSentence ?? home.label }), canRetry: true };
}

/**
 * The one presentation owner for a Home authentication action.
 *
 * Every entry surface — Welcome, the shared auth-entry host, invitation and
 * mail landings — renders the same label and icon for the same execution. A
 * built-in native method must never fall through to the OAuth provider label,
 * because the Home's method display name is server-authored English and the
 * generic wording hides which journey the card actually starts.
 */
export function describeHomeAuthenticationAction(input: Readonly<{
    execution: HomeAuthenticationExecution;
    /** Localized or Home-published label, used only by real external providers. */
    providerName: string;
    certificate?: HomeAuthenticationCertificate | null;
}>): HomeAuthenticationActionPresentation {
    const execution = input.execution;
    if (execution.kind === 'generated_key') {
        return { slug: 'generated-key', title: t('welcome.welcomePrimaryButton'), description: t('welcome.welcomePrimarySubtitle'), iconName: 'arrow-right' };
    }
    if (execution.kind === 'key_entry') {
        return { slug: 'key-entry', title: t('welcome.continueWithKey'), description: t('welcome.keyEntryDescription'), iconName: 'key' };
    }
    if (execution.kind === 'mtls') {
        const enrollment = execution.action === 'provision' && execution.mode === 'keyed';
        const certificate = input.certificate;
        return {
            slug: enrollment ? 'mtls-provision' : 'mtls',
            title: enrollment ? t('welcome.createAccountWithCertificate') : t('welcome.signInWithCertificate'),
            description: certificate
                ? t('welcome.boundCertificateDescription', { certificate: certificate.label.trim() || t('homesJourneys.certificate.unnamed') })
                : t('welcome.certificateDescription'),
            ...(certificate?.browserAvailable && execution.action !== 'connect' ? { browserChoice: t('welcome.certificateBrowserChoice') } : {}),
            iconName: 'seal-check',
        };
    }
    if (execution.kind === 'email_password') {
        return {
            slug: `email-password-${execution.action}`,
            title: execution.action === 'provision'
                ? t('settingsAccount.nativePassword.signUpWithEmail')
                : execution.action === 'connect'
                    ? t('settingsAccount.nativePassword.connectTitle')
                    : t('settingsAccount.nativePassword.title'),
            description: execution.action === 'provision'
                ? t('welcome.emailCreateDescription')
                : execution.action === 'connect'
                    ? t('welcome.emailConnectDescription')
                    : t('welcome.emailSignInDescription'),
            iconName: 'envelope',
        };
    }
    return {
        slug: `provider-${execution.providerId}`,
        title: t('welcome.signUpWithProvider', { provider: input.providerName }),
        iconName: oauthProviderIconName(execution.providerId),
    };
}

/** The same catalog presentation follows an external sign-in into its browser wait and return. */
export function describeOAuthProvider(
    providerId: string,
    presentation?: Pick<AuthEntryProviderPresentationV1, 'displayName' | 'iconHint'>,
): Readonly<{ providerName: string; badgeIconName?: IconName }> {
    const provider = getAuthProvider(providerId);
    const hint = normalizeProviderId(presentation?.iconHint);
    const hintedProvider = hint ? authProviderRegistry.find((entry) => normalizeProviderId(entry.id) === hint) : undefined;
    return {
        providerName: presentation?.displayName ?? provider?.displayName ?? providerId,
        badgeIconName: asIconName(hintedProvider?.badgeIconName) ?? asIconName(hint) ?? asIconName(provider?.badgeIconName),
    };
}

export function oauthProviderIconName(
    providerId: string,
    presentation?: AuthEntryProviderPresentationV1,
): IconName {
    return describeOAuthProvider(providerId, presentation).badgeIconName ?? 'sign-in';
}
