import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { HomeTargetInput } from '@happier-dev/cli-common/homeTarget';

import 'fake-indexeddb/auto';
import { renderScreen } from '@/dev/testkit/render/renderScreen';
import { standardCleanup } from '@/dev/testkit/cleanup/standardCleanup';
import { teamInvitationPreviewFixture } from '@/dev/testkit/fixtures/teamFixtures';
import { createSignInServiceFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { createAccountTokenForTests, createHomeGovernanceHarness, installHomeGovernanceBoundaries,
    waitForHomeGovernance, type HomeDomainAnswer } from '@/dev/testkit/harness/homeGovernanceHarness';
import { installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { AuthEntryProjectionV1Schema } from '@happier-dev/protocol/auth/entry';
import { TeamInvitationAcceptResultV1Schema, TeamInvitationPreviewResultV1Schema } from '@happier-dev/protocol/teams';
import { parseToken } from '@/utils/auth/parseToken';
import { t } from '@/text';


// These handlers answer only HTTP boundary requests. Internal discovery,
// request authority, invitation Actions and error classification stay real.
const endpointFetch = vi.fn();
const authorityFetch = vi.fn();
const acceptHttpResponse = vi.fn<() => HomeDomainAnswer>();

const routerReplaceSpy = vi.hoisted(() => vi.fn());
const routerPushSpy = vi.hoisted(() => vi.fn());
vi.mock('expo-router', async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    return createExpoRouterMock({ router: { replace: routerReplaceSpy, push: routerPushSpy } }).module;
});

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock({
        useWindowDimensions: () => ({ width: 390, height: 844, scale: 2, fontScale: 2 }),
    });
});

vi.mock('@/assets/onboarding/planet-dark.jpg', () => ({ default: 'planet-dark.jpg' }));
vi.mock('@/assets/onboarding/planet-light.jpg', () => ({ default: 'planet-light.jpg' }));
vi.mock('@/assets/images/logotype-light.png', () => ({ default: 'logotype-light.png' }));

vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock({ confirmResult: true }).module);

const home = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(home);
installDisconnectedServerSocketBoundary();
const { TeamAuthEntrySurface } = await import('./TeamAuthEntrySurface');
const { TokenStorage } = await import('@/auth/storage/tokenStorage');
const { resolveServerCredentialAccountScope } = await import('@/sync/domains/scope/serverCredentialAccountScope');

const ENTRY_PATH = '/v1/auth/entry';
const PREVIEW_PATH = '/v1/team-invitations/preview';
const ACCEPT_PATH = '/v1/team-invitations/accept';
let homeId: string;
let accountServiceAvailable = false;

function authenticatedEntryRequests() {
    return home.requestsFor(ENTRY_PATH).filter(request => request.token !== null);
}
function expectEntryAccount(accountScope: { serverId: string; accountId: string }) {
    const request = authenticatedEntryRequests().at(-1);
    expect(request).toMatchObject({ serverUrl: 'https://home.example.test', path: ENTRY_PATH });
    expect(request?.token && parseToken(request.token)).toBe(accountScope.accountId);
}
/** One Join press sends one admission, after the App has read what applies to it. */
async function expectAcceptedAs(accountScope: { serverId: string; accountId: string }, admission: object) {
    await waitForHomeGovernance(() => expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(1));
    const [request] = home.requestsFor(ACCEPT_PATH);
    expect(request).toMatchObject({ serverUrl: 'https://home.example.test', input: { v: 1, ...admission } });
    expect(request?.token && parseToken(request.token)).toBe(accountScope.accountId);
}
async function setAccount(accountId: string) {
    expect(await TokenStorage.setCredentialsForServerUrl('https://home.example.test', { serverId: homeId },
        { token: createAccountTokenForTests(accountId, { currentAccount: true }) })).toBe(true);
}

const target: HomeTargetInput = Object.freeze({
    kind: 'descriptor',
    authority: 'trusted_enrollment',
    descriptor: {
        v: 1 as const,
        homeServerIdentityId: 'srv_team-home',
        canonicalServerUrl: 'https://home.example.test',
        revision: 1,
        endpoints: [{ kind: 'https' as const, url: 'https://home.example.test' }],
    },
});

function readyResponse(
    scope: 'team' | 'invitation' = 'team',
    currentAccountRecipientStatus?: 'already_verified' | 'verification_required',
    account?: Readonly<{ firstName: string | null; lastName: string | null; username: string | null; avatarUrl: string | null }>,
    homeDisplayName = 'Acme Home',
    actions: readonly Record<string, unknown>[] = [{
        kind: 'authenticate',
        methodId: 'home-password',
        action: 'login',
        mode: 'keyed',
        origin: 'home',
        presentation: { displayName: 'Password' },
    }, {
        kind: 'authenticate',
        methodId: 'team-oidc',
        action: 'connect',
        mode: 'either',
        origin: 'team',
        presentation: { displayName: 'Acme SSO' },
    }, ...(currentAccountRecipientStatus === 'verification_required'
        ? [{ kind: 'switch_account' }]
        : [])],
) {
    return new Response(JSON.stringify(AuthEntryProjectionV1Schema.parse({
        v: 1,
        state: 'admission_required',
        scope: { kind: scope },
        home: { serverId: 'srv_team-home', displayName: homeDisplayName, storageMode: 'plain' },
        ...(account ? { account } : {}),
        team: {
            teamId: 'team-1',
            name: 'A very long Team name that remains fully available to assistive technology',
            logo: {
                path: '/v1/teams/team-1/logo',
                url: 'https://home.example.test/v1/teams/team-1/logo',
            },
        },
        ...(scope === 'invitation'
            ? { invitationEmailVerificationRequired }
            : {}),
        ...(entrySignInService ? { signInService: entrySignInService } : {}),
        actions,
        ...(currentAccountRecipientStatus ? { currentAccountRecipientStatus } : {}),
        ...(entryInvitationPreview ? { preview: entryInvitationPreview } : {}),
        autoRedirect: null,
    })), { status: 200 });
}

function nativeMtlsReadyResponse() {
    return readyResponse('invitation', undefined, undefined, 'Acme Home', [{
            kind: 'authenticate',
            methodId: 'mtls',
            action: 'login',
            mode: 'keyless',
            origin: 'home',
            presentation: { displayName: 'Certificate' },
        }]);
}

/**
 * The bounded preview the Home returns for an active offer. Every consequence a
 * join screen states comes from here, so a test that changes what the person is
 * agreeing to changes this fixture rather than the screen's own wording.
 */
function activePreview(overrides: Parameters<typeof teamInvitationPreviewFixture>[0] = {}) {
    return teamInvitationPreviewFixture({
        ...overrides,
        home: { serverId: 'srv_team-home', displayName: 'home.example.test', ...overrides?.home },
        team: { name: 'A very long Team name that remains fully available to assistive technology', ...overrides?.team },
    });
}

function actionIconNames(
    screen: Awaited<ReturnType<typeof renderScreen>>,
    actionTestId: string,
): readonly string[] {
    return screen.findAllByTestId(`${actionTestId}-icon`)
        .map((node) => node.props.name)
        .filter((name): name is string => typeof name === 'string');
}

async function waitForTestId(
    screen: Awaited<ReturnType<typeof renderScreen>>,
    testID: string,
) {
    await waitForHomeGovernance(() => expect(screen.findByTestId(testID), JSON.stringify({
        text: screen.getTextContent(),
        requests: home.requests.map(({ path, serverUrl, token }) => ({ path, serverUrl, authenticated: Boolean(token) })),
    })).not.toBeNull());
    return screen.findByTestId(testID)!;
}

let entryScope: 'team' | 'invitation' = 'team';
let entrySignInService: unknown;
let previewResult: unknown;
let invitationEmailVerificationRequired = true;
let entryInvitationPreview: unknown;

/** The endpoint calls a join page makes, separated from the preview reads. */
function authEntryCalls() {
    return home.requestsFor(ENTRY_PATH);
}

describe('TeamAuthEntrySurface', () => {
    beforeEach(async () => {
        standardCleanup();
        await home.reset();
        homeId = await home.addHome({ name: 'Acme Home', serverUrl: 'https://home.example.test',
            serverIdentityId: 'srv_team-home', accountId: 'account-1', currentAccount: true, teamsEnabled: true });
        const binding = await resolveServerCredentialAccountScope(homeId);
        if (binding.kind !== 'bound' || binding.scope.accountId !== 'account-1') {
            throw new Error(`Expected the fixture's saved Home Account, received ${JSON.stringify(binding)}`);
        }
        homeId = binding.scope.serverId;
        const credentials = await TokenStorage.getCredentialsForServerUrl('https://home.example.test', { serverId: homeId });
        expect(credentials && parseToken(credentials.token)).toBe('account-1');
        endpointFetch.mockReset();
        authorityFetch.mockReset();
        acceptHttpResponse.mockReset().mockReturnValue({ body: TeamInvitationAcceptResultV1Schema.parse({ outcome: 'joined', teamId: 'team-1' }) });
        entryScope = 'team';
        entrySignInService = undefined;
        entryInvitationPreview = undefined;
        accountServiceAvailable = false;
        routerPushSpy.mockReset();
        invitationEmailVerificationRequired = true;
        previewResult = { outcome: 'ok', preview: activePreview() };
        endpointFetch.mockImplementation(async (path: string) => (
            String(path).includes('/team-invitations/preview')
                ? new Response(JSON.stringify(previewResult), { status: 200 })
                : readyResponse(entryScope)
        ));
        authorityFetch.mockImplementation(async () => readyResponse(entryScope));
        home.answer(homeId, ENTRY_PATH, { select: async (_input, request) => {
            const handler = new Headers(request.init?.headers).has('Authorization') ? authorityFetch : endpointFetch;
            const response: Response = await handler(ENTRY_PATH, request.init);
            return { status: response.status, body: await response.clone().json() };
        } });
        home.answer(homeId, PREVIEW_PATH, { select: async (_input, request) => {
            const response: Response = await endpointFetch(PREVIEW_PATH, request.init);
            return { status: response.status, body: await response.clone().json() };
        } });
        home.answer(homeId, ACCEPT_PATH, { select: () => acceptHttpResponse() });
        const serviceId = await home.addHome({ name: 'Acme Accounts', serverUrl: 'https://accounts.example.test',
            serverIdentityId: 'srv_accounts', accountId: null, active: false });
        const serviceFeatures = createSignInServiceFeaturesResponse('https://accounts.example.test');
        const features = {
            ...serviceFeatures,
            capabilities: { ...serviceFeatures.capabilities, serverIdentity: { serverIdentityId: 'srv_accounts' } },
            accountServicePresentation: { v: 1, displayName: 'Acme Accounts' },
        };
        home.answer(serviceId, '/v1/features', { select: () => accountServiceAvailable
            ? { body: features } : { dispatchThenFail: true } });
        home.answer(serviceId, ENTRY_PATH, { body: AuthEntryProjectionV1Schema.parse({
            v: 1, state: 'ready', scope: { kind: 'home' },
            actions: [{ kind: 'authenticate', methodId: 'key_challenge', action: 'login', mode: 'keyed', origin: 'home',
                presentation: { displayName: 'Account key' } }],
            autoRedirect: null,
        }) });
    });

    afterEach(() => standardCleanup());

    it('renders a wrapping Team identity and keeps the exact Home target on action selection', async () => {
        const onSelectAction = vi.fn();
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                teamId="team-1"
                target={target}
                onSelectAction={onSelectAction}
                onBack={() => {}}
            />,
        );

        await waitForTestId(screen, 'team-auth-entry-ready');

        expect(screen.findByTestId('team-auth-entry-shell')).toBeTruthy();
        const shell = screen.findAll((node) => node.props.testID === 'team-auth-entry-shell')
            .find((node) => 'showMobileWordmark' in node.props);
        expect(shell?.props.showMobileWordmark).toBe(true);
        const heading = screen.findByTestId('team-auth-entry-heading');
        // The heading is the connect family question's title: announced as a header with the Team's full name.
        expect(heading?.props.accessibilityRole).toBe('header');
        expect(heading?.props.children).toContain('A very long Team name');
        expect(heading?.props.numberOfLines).toBeUndefined();
        expect(screen.findByTestId('team-auth-entry-logo')?.props.accessibilityElementsHidden).toBe(true);
        expect(screen.findAllByTestId('team-auth-entry-account-label')).toHaveLength(0);

        await screen.pressByTestIdAsync('team-auth-entry-action:team-oidc');
        expect(onSelectAction).toHaveBeenCalledWith({
            action: expect.objectContaining({ methodId: 'team-oidc', origin: 'team' }),
            teamId: 'team-1',
            teamName: 'A very long Team name that remains fully available to assistive technology',
            teamLogo: expect.objectContaining({ url: 'https://home.example.test/v1/teams/team-1/logo' }),
            target,
        });
        expect(onSelectAction.mock.calls[0]?.[0].target).toBe(target);
        expect(home.requestsFor(ENTRY_PATH)).toEqual([expect.objectContaining({
            input: { v: 1, scope: { kind: 'team', teamId: 'team-1' } }, token: null,
        })]);
    });

    it('renders native mTLS for invitation entry when the Home admits it', async () => {
        entryScope = 'invitation';
        endpointFetch.mockImplementation(async (path: string) => (
            String(path).includes('/team-invitations/preview')
                ? new Response(JSON.stringify(previewResult), { status: 200 })
                : nativeMtlsReadyResponse()
        ));
        const onSelectAction = vi.fn();
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{ token: 'M'.repeat(43) }}
                target={target}
                onSelectAction={onSelectAction}
                onAdmissionComplete={() => {}}
            />,
        );

        await waitForTestId(screen, 'team-auth-entry-ready');
        await screen.pressByTestIdAsync('team-auth-entry-action:mtls');

        expect(onSelectAction).toHaveBeenCalledWith(expect.objectContaining({
            action: expect.objectContaining({ methodId: 'mtls' }),
            teamId: 'team-1',
        }));
        // A certificate login wears the certificate glyph here for the same
        // reason it does on Welcome and the shared auth host: one owner answers
        // per execution, so the same journey never looks like two.
        expect(actionIconNames(screen, 'team-auth-entry-action:mtls')).toContain('seal-check');
    });

    it('renders each admitted authentication action with the shared entry icon', async () => {
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                teamId="team-1"
                target={target}
                onSelectAction={vi.fn()}
                onBack={() => {}}
            />,
        );

        await waitForTestId(screen, 'team-auth-entry-ready');

        expect(actionIconNames(screen, 'team-auth-entry-action:team-oidc')).toContain('sign-in');
        expect(actionIconNames(screen, 'team-auth-entry-action:home-password')).toContain('sign-in');
    });

    it('offers each Home sign-in and sign-up journey once, named by what it does, leading with New here', async () => {
        // A Home publishes `login` and `provision` per native method. Both are
        // genuinely different journeys; naming both "Continue with <method>"
        // made one invitation page show every method twice.
        entryScope = 'invitation';
        const homeAction = (methodId: string, action: string, mode: string, displayName: string) => ({
            kind: 'authenticate', methodId, action, mode, origin: 'home', presentation: { displayName },
        });
        const actions = [
            homeAction('key_challenge', 'login', 'keyed', 'Device key'),
            homeAction('key_challenge', 'provision', 'keyed', 'Device key'),
            homeAction('email_password', 'login', 'keyless', 'Email and password'),
            homeAction('email_password', 'provision', 'keyless', 'Email and password'),
            homeAction('mtls', 'login', 'keyless', 'Certificate'),
            homeAction('mtls', 'provision', 'keyed', 'Certificate'),
            homeAction('mtls', 'provision', 'keyless', 'Certificate'),
        ];
        endpointFetch.mockImplementation(async (path: string) => (
            String(path).includes('/team-invitations/preview')
                ? new Response(JSON.stringify(previewResult), { status: 200 })
                : readyResponse('invitation', undefined, undefined, 'Acme Home', actions)
        ));
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{ token: 'D'.repeat(43) }}
                target={target}
                onSelectAction={vi.fn()}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-ready');

        const cards = screen.tree.root.findAll(
            (node) => typeof (node.props as { testID?: unknown }).testID === 'string'
                && String((node.props as { testID: string }).testID).startsWith('team-auth-entry-action:')
                && typeof (node.props as { title?: unknown }).title === 'string',
            { deep: true },
        ).map((node) => node.props as { testID: string; title: string; primary?: boolean });
        const unique = cards.filter((card, index) => cards.findIndex((other) => other.testID === card.testID && other.title === card.title) === index);
        expect(unique.map((card) => card.title)).toEqual([
            t('welcome.welcomePrimaryButton'),
            t('welcome.continueWithKey'),
            t('settingsAccount.nativePassword.title'),
            t('settingsAccount.nativePassword.signUpWithEmail'),
            t('welcome.signInWithCertificate'),
            t('welcome.createAccountWithCertificate'),
        ]);
        expect(unique.map((card) => card.primary === true)).toEqual([true, false, false, false, false, false]);
    });

    it('renders the provider icon hint the Home projected for a Team action', async () => {
        // The Home already sends a bounded icon hint with every Team-origin
        // provider action. Dropping it made every Team provider render the same
        // generic entry glyph, so the surface said less than the wire carried.
        const hinted = () => readyResponse('team', undefined, undefined, 'Acme Home', [{
            kind: 'authenticate',
            methodId: 'team-oidc',
            action: 'connect',
            mode: 'either',
            origin: 'team',
            presentation: { displayName: 'Acme SSO', iconHint: 'github-logo' },
        }, {
            kind: 'authenticate',
            methodId: 'team-unknown-hint',
            action: 'connect',
            mode: 'either',
            origin: 'team',
            presentation: { displayName: 'Other SSO', iconHint: 'not-an-icon-this-app-ships' },
        }]);
        endpointFetch.mockImplementation(async (path: string) => (
            String(path).includes('/team-invitations/preview')
                ? new Response(JSON.stringify(previewResult), { status: 200 })
                : hinted()
        ));
        authorityFetch.mockImplementation(async () => hinted());
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                teamId="team-1"
                target={target}
                onSelectAction={vi.fn()}
                onBack={() => {}}
            />,
        );

        await waitForTestId(screen, 'team-auth-entry-ready');

        expect(actionIconNames(screen, 'team-auth-entry-action:team-oidc')).toContain('github-logo');
        // A hint this app has no glyph for falls back to the shared entry icon
        // rather than blanking the card.
        expect(actionIconNames(screen, 'team-auth-entry-action:team-unknown-hint')).toContain('sign-in');
    });

    it.each([
        ['provider_disabled', 'teams.entry.providerUnavailableDisabled'],
        ['provider_setup_incomplete', 'teams.entry.providerUnavailableSetupIncomplete'],
        ['provider_unavailable', 'teams.entry.providerUnavailableUnavailable'],
    ] as const)('names the unavailable sign-in reason %s without offering a Retry', async (reason, message) => {
        // teams-lane-03/01 §10.2 / TA-R17: the per-provider safe unavailable reason
        // is a real wire field, so the page says it instead of dropping the choice.
        const withUnavailable = () => readyResponse('team', undefined, undefined, 'Acme Home', [{
            kind: 'provider_unavailable',
            methodId: 'team-backup',
            origin: 'team',
            presentation: { displayName: 'Backup SSO', providerKind: 'oidc' },
            reason,
        }, {
            kind: 'authenticate',
            methodId: 'team-oidc',
            action: 'connect',
            mode: 'either',
            origin: 'team',
            presentation: { displayName: 'Acme SSO', providerKind: 'oidc', connectButtonColor: '#0f62fe', supportsProfileBadge: false },
        }]);
        endpointFetch.mockImplementation(async (path: string) => (
            String(path).includes('/team-invitations/preview')
                ? new Response(JSON.stringify(previewResult), { status: 200 })
                : withUnavailable()
        ));
        authorityFetch.mockImplementation(async () => withUnavailable());
        const onSelectAction = vi.fn();
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                teamId="team-1"
                target={target}
                onSelectAction={onSelectAction}
                onBack={() => {}}
            />,
        );

        await waitForTestId(screen, 'team-auth-entry-ready');
        const unavailable = screen.findByTestId('team-auth-entry-unavailable:team-backup');
        if (!unavailable) throw new Error('expected the unavailable Team sign-in to be named');
        expect(screen.getTextContent()).toContain(t('teams.entry.providerUnavailableTitle', { method: 'Backup SSO' }));
        expect(screen.getTextContent()).toContain(t(message));
        expect(unavailable.props.onPress).toBeUndefined();
        // The runnable choice is unaffected by the richer descriptor.
        expect(screen.findByTestId('team-auth-entry-action:team-oidc')).not.toBeNull();

        expect(onSelectAction).not.toHaveBeenCalled();
    });

    it('admits only one action at a time and marks the selected action busy', async () => {
        let releaseAction!: () => void;
        const actionPending = new Promise<void>((resolve) => {
            releaseAction = resolve;
        });
        const onSelectAction = vi.fn(() => actionPending);
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                teamId="team-1"
                target={target}
                onSelectAction={onSelectAction}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-ready');

        await act(async () => {
            screen.pressByTestId('team-auth-entry-action:team-oidc');
            await Promise.resolve();
        });

        expect(screen.findByTestId('team-auth-entry-action:home-password')?.props.disabled).toBe(true);
        // The shared web Pressable keeps a busy opener focusable for a dialog;
        // its semantic state and admission guard still refuse repeat activation.
        expect(screen.findByTestId('team-auth-entry-action:team-oidc')?.props.accessibilityState).toMatchObject({ disabled: true, busy: true });
        await act(async () => {
            screen.pressByTestId('team-auth-entry-action:team-oidc');
            screen.pressByTestId('team-auth-entry-action:home-password');
        });
        expect(onSelectAction).toHaveBeenCalledOnce();

        await act(async () => releaseAction());
        expect(screen.findByTestId('team-auth-entry-action:home-password')?.props.disabled).toBe(false);
        await screen.pressByTestIdAsync('team-auth-entry-action:team-oidc');
        expect(onSelectAction).toHaveBeenCalledTimes(2);
    });

    it('fails a mismatched Team projection closed and retries from a polite terminal state', async () => {
        endpointFetch
            .mockResolvedValueOnce(new Response(JSON.stringify({
                v: 1,
                state: 'admission_required',
                scope: { kind: 'team' },
                home: { serverId: 'srv_team-home', displayName: 'Acme Home', storageMode: 'plain' },
                team: { teamId: 'team-other', name: 'Other', logo: null },
                actions: [],
                autoRedirect: null,
            }), { status: 200 }))
            .mockResolvedValueOnce(readyResponse());
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                teamId="team-1"
                target={target}
                onSelectAction={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-incompatible');

        // The terminal step is announced politely as it arrives.
        expect(screen.findAll((node) => node.props.role === 'status'
            && node.props['aria-live'] === 'polite'
            && node.props.accessibilityLiveRegion === 'polite')).not.toHaveLength(0);

        await screen.pressByTestIdAsync('team-auth-entry-incompatible-action');
        expect(await waitForTestId(screen, 'team-auth-entry-ready')).toBeTruthy();
    });

    it('says why a Team destination is unavailable, and stays non-enumerating when the Home will not say', async () => {
        endpointFetch.mockReset();
        endpointFetch.mockResolvedValueOnce(new Response(JSON.stringify({
            v: 1,
            state: 'unavailable',
            scope: { kind: 'team' },
            reason: 'sso_required',
            autoRedirect: null,
        }), { status: 200 }));
        const named = await renderScreen(
            <TeamAuthEntrySurface teamId="team-1" target={target} onSelectAction={() => {}} />,
        );
        await waitForTestId(named, 'team-auth-entry-unavailable');

        expect(named.getTextContent()).toContain(t('teams.entry.ssoRequiredTitle'));
        expect(named.getTextContent()).toContain(t('teams.entry.ssoRequiredBody'));

        endpointFetch.mockReset();
        endpointFetch.mockResolvedValue(new Response(JSON.stringify({
            v: 1,
            state: 'unavailable',
            scope: { kind: 'team' },
            reason: 'entry_not_available',
            autoRedirect: null,
        }), { status: 200 }));
        const opaque = await renderScreen(
            <TeamAuthEntrySurface teamId="team-1" target={target} onSelectAction={() => {}} />,
        );
        await waitForTestId(opaque, 'team-auth-entry-unavailable');

        expect(opaque.getTextContent()).toContain(t('teams.errors.notFound'));
        expect(opaque.getTextContent()).not.toContain(t('teams.entry.ssoRequiredTitle'));
        expect(opaque.findAllByTestId('team-auth-entry-unavailable-reason')).toHaveLength(0);
    });

    it('suppresses retry for the terminal non-enumerating entry-not-available answer', async () => {
        endpointFetch.mockReset();
        endpointFetch.mockResolvedValue(new Response(JSON.stringify({
            v: 1,
            state: 'unavailable',
            scope: { kind: 'team' },
            reason: 'entry_not_available',
            autoRedirect: null,
        }), { status: 200 }));
        const screen = await renderScreen(
            <TeamAuthEntrySurface teamId="team-1" target={target} onSelectAction={() => {}} />,
        );
        await waitForTestId(screen, 'team-auth-entry-unavailable');

        expect(screen.findByTestId('team-auth-entry-unavailable-action')).toBeNull();
        expect(screen.findByTestId('team-auth-entry-unavailable-secondary-action')).not.toBeNull();
    });

    it('says Teams are turned off on this Home instead of claiming the Team does not exist', async () => {
        // A capable, reachable Home with Teams administratively disabled answers
        // the non-enumerating `entry_not_available` on the entry projection and
        // its own declared `feature_unavailable` on the preview. Reading only
        // the first sent a valid invitation holder to "Team not found".
        const token = 'F'.repeat(43);
        previewResult = { outcome: 'feature_unavailable' };
        endpointFetch.mockReset();
        endpointFetch.mockImplementation(async (path: string) => (
            String(path).includes('/team-invitations/preview')
                ? new Response(JSON.stringify(previewResult), { status: 200 })
                : new Response(JSON.stringify({
                    v: 1,
                    state: 'unavailable',
                    scope: { kind: 'invitation' },
                    reason: 'entry_not_available',
                    autoRedirect: null,
                }), { status: 200 })
        ));

        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{ token }}
                target={target}
                onSelectAction={() => {}}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-unavailable');
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        expect(screen.getTextContent()).toContain(t('teams.unavailable.title'));
        expect(screen.getTextContent()).toContain(t('teams.unavailable.disabled'));
        expect(screen.getTextContent()).not.toContain(t('teams.errors.notFound'));
    });

    it.each([
        ['revoked', 'teams.join.revokedTitle', 'teams.join.askForNew'],
        // The person who used it may be the one reading this, signed out.
        ['used', 'teams.join.usedTitle', 'teams.join.usedBody'],
        ['expired', 'teams.join.expiredTitle', 'teams.join.askForNew'],
        ['team_archived', 'teams.join.archivedTitle', 'teams.join.archivedBody'],
    ] as const)('shows the exact invitation refusal and recovery for %s', async (reason, title, body) => {
        endpointFetch.mockImplementation(async (path: string) => new Response(JSON.stringify(
            path === PREVIEW_PATH
                ? TeamInvitationPreviewResultV1Schema.parse({ outcome: 'unavailable', reason })
                : AuthEntryProjectionV1Schema.parse({
                    v: 1, state: 'unavailable', scope: { kind: 'invitation' },
                    reason: 'invitation_unavailable', autoRedirect: null,
                }),
        ), { status: 200 }));

        const screen = await renderScreen(<TeamAuthEntrySurface invitation={{ token: 'F'.repeat(43) }}
            target={target} onSelectAction={() => {}} onAdmissionComplete={() => {}} />);
        await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain(t(title)));
        expect(screen.getTextContent()).toContain(t(body));
        expect(screen.findByTestId('team-auth-entry-unavailable-secondary-action')).not.toBeNull();
        expect(screen.findByTestId('team-auth-entry-unavailable-action')).toBeNull();
    });

    it('offers a way out of a Team it cannot enter instead of only an endless retry', async () => {
        // Every §10 refusal ends with "or go back to your own work". A Team page
        // opened from a public link has no other exit, so the terminal card owns
        // one — the same exit the OAuth Team failure card already offers.
        routerReplaceSpy.mockClear();
        endpointFetch.mockReset();
        endpointFetch.mockResolvedValue(new Response(JSON.stringify({
            v: 1,
            state: 'unavailable',
            scope: { kind: 'team' },
            reason: 'sso_required',
            autoRedirect: null,
        }), { status: 200 }));
        const screen = await renderScreen(
            <TeamAuthEntrySurface teamId="team-1" target={target} onSelectAction={() => {}} />,
        );
        await waitForTestId(screen, 'team-auth-entry-unavailable');

        const leaveId = 'team-auth-entry-unavailable-secondary-action';
        expect(screen.findHostByTestId(leaveId)?.props.accessibilityLabel).toBe(t('teams.entry.returnToHappier'));
        expect(screen.findHostByTestId('team-auth-entry-unavailable-action')).toBeNull();
        await screen.pressByTestIdAsync(leaveId);

        expect(routerReplaceSpy).toHaveBeenCalledWith('/');
    });

    it('takes an already-admitted member straight on, without another sign-in or a second press', async () => {
        const accountScope = Object.freeze({ serverId: homeId, accountId: 'account-1' });
        authorityFetch.mockResolvedValueOnce(new Response(JSON.stringify({
            v: 1,
            state: 'already_member',
            scope: { kind: 'team' },
            home: { serverId: 'srv_team-home', displayName: 'Acme Home', storageMode: 'plain' },
            account: { firstName: 'Alice', lastName: 'Chen', username: 'alice', avatarUrl: null },
            team: { teamId: 'team-1', name: 'Acme', logo: null },
            actions: [{ kind: 'continue' }],
            autoRedirect: null,
        }), { status: 200 }));
        const onContinue = vi.fn();
        const onSelectAction = vi.fn();
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                teamId="team-1"
                target={target}
                accountScope={accountScope}
                onContinue={onContinue}
                onSelectAction={onSelectAction}
            />,
        );
        await vi.waitFor(() => expect(onContinue).toHaveBeenCalledTimes(1));

        // The projection is asked for as this exact Account, not anonymously.
        expectEntryAccount(accountScope);
        expect(endpointFetch).not.toHaveBeenCalled();
        expect(screen.findAllByTestId('team-auth-entry-action:home-password')).toHaveLength(0);
        expect(screen.findAllByTestId('team-auth-entry-continue')).toHaveLength(0);
        expect(onSelectAction).not.toHaveBeenCalled();
    });

    it('renders the authenticated Account on admission and updates it when the exact scope changes', async () => {
        authorityFetch
            .mockResolvedValueOnce(readyResponse('team', undefined, {
                firstName: 'Alice', lastName: 'Chen', username: 'alice', avatarUrl: null,
            }))
            .mockResolvedValueOnce(readyResponse('team', undefined, {
                firstName: 'Bob', lastName: null, username: 'bob', avatarUrl: null,
            }));
        const firstScope = Object.freeze({ serverId: homeId, accountId: 'account-alice' });
        const secondScope = Object.freeze({ serverId: homeId, accountId: 'account-bob' });
        await setAccount('account-alice');
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                teamId="team-1"
                target={target}
                accountScope={firstScope}
                onContinue={() => {}}
                onSelectAction={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-account-label');
        expect(screen.findByTestId('team-auth-entry-account-label')?.props.children)
            .toBe('Signed in as Alice Chen');

        await setAccount('account-bob');
        await screen.update(
            <TeamAuthEntrySurface
                teamId="team-1"
                target={target}
                accountScope={secondScope}
                onContinue={() => {}}
                onSelectAction={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-account-label');
        expect(screen.findByTestId('team-auth-entry-account-label')?.props.children)
            .toBe('Signed in as Bob');
    });

    it('keeps a member on ordinary admission when the Home does not project continuation', async () => {
        authorityFetch.mockResolvedValueOnce(readyResponse());
        const onContinue = vi.fn();
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                teamId="team-1"
                target={target}
                accountScope={{ serverId: homeId, accountId: 'account-1' }}
                onContinue={onContinue}
                onSelectAction={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-ready');

        expect(screen.findAllByTestId('team-auth-entry-continue')).toHaveLength(0);
        expect(screen.findByTestId('team-auth-entry-action:team-oidc')).toBeTruthy();
        expect(onContinue).not.toHaveBeenCalled();
    });

    it('offers the admitted authentication methods before an invitation has an Account scope', async () => {
        entryScope = 'invitation';
        const onSelectAction = vi.fn();
        const token = 'A'.repeat(43);
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{ token }}
                target={target}
                onSelectAction={onSelectAction}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-ready');

        expect(screen.findByTestId('team-auth-entry-join')).toBeNull();
        expect(await waitForTestId(screen, 'team-join-preview')).toBeTruthy();
        expect(screen.getTextContent()).toContain(t('teams.entry.readyStatus'));
        expect(home.requestsFor(PREVIEW_PATH)).toEqual([expect.objectContaining({ input: { v: 1, token }, token: null })]);
        await screen.pressByTestIdAsync('team-auth-entry-action:home-password');
        expect(onSelectAction).toHaveBeenCalledWith(expect.objectContaining({
            action: expect.objectContaining({ methodId: 'home-password', origin: 'home' }),
            invitationEmailVerificationRequired: true,
        }));
    });

    it('keeps addressed invitation provisioning distinct from transferable mailbox proof', async () => {
        entryScope = 'invitation';
        invitationEmailVerificationRequired = false;
        previewResult = {
            outcome: 'ok',
            preview: activePreview({ recipientEmailMask: 'p•••@example.test' }),
        };
        const onSelectAction = vi.fn();
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{ token: 'F'.repeat(43) }}
                target={target}
                onSelectAction={onSelectAction}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-ready');
        await waitForTestId(screen, 'team-join-preview');

        await screen.pressByTestIdAsync('team-auth-entry-action:home-password');

        expect(onSelectAction).toHaveBeenCalledWith(expect.objectContaining({
            invitationEmailVerificationRequired: false,
        }));
    });

    it('renders the Home name from the auth-entry projection instead of the preview or target URL', async () => {
        entryScope = 'invitation';
        previewResult = {
            outcome: 'ok',
            preview: activePreview({
                home: { serverId: 'srv_team-home', displayName: 'Stale Preview Home', storageMode: null },
            }),
        };
        endpointFetch.mockImplementation(async (path: string) => (
            String(path).includes('/team-invitations/preview')
                ? new Response(JSON.stringify(previewResult), { status: 200 })
                : readyResponse('invitation', undefined, undefined, 'Canonical Acme Home')
        ));
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{ token: 'N'.repeat(43) }}
                target={target}
                onSelectAction={() => {}}
                onAdmissionComplete={() => {}}
            />,
        );

        await waitForTestId(screen, 'team-join-preview');
        // Meta facts keep their words together with no-break spaces.
        const text = screen.getTextContent().replace(/\u00A0/g, ' ');
        expect(text).toContain('Canonical Acme Home');
        expect(text).not.toContain('Stale Preview Home');
        expect(text).not.toContain('edge.example.test');
    });

    it('accepts an existing-Account invitation only after explicit Join confirmation', async () => {
        entryScope = 'invitation';
        acceptHttpResponse.mockReturnValueOnce({ body: TeamInvitationAcceptResultV1Schema.parse({ outcome: 'joined', teamId: 'team-1' }) });
        const onAdmissionComplete = vi.fn();
        const accountScope = Object.freeze({ serverId: homeId, accountId: 'account-1' });
        const token = 'A'.repeat(43);
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{ token, accountScope }}
                target={target}
                onSelectAction={() => {}}
                onAdmissionComplete={onAdmissionComplete}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-ready');

        expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(0);
        expectEntryAccount(accountScope);

        // The consequences of joining are stated before the confirmation exists.
        await waitForTestId(screen, 'team-join-preview');
        expect(screen.findByTestId('team-join-preview-role')).toBeTruthy();
        expect(screen.findByTestId('team-join-preview-history')).toBeTruthy();
        expect(screen.findByTestId('team-join-preview-expiry')).toBeTruthy();
        // Signed in and ready to join: the guidance names that state, never another sign-in.
        expect(screen.getTextContent()).toContain(t('teams.entry.readyToJoinStatus'));
        expect(screen.getTextContent()).not.toContain(t('teams.entry.readyStatus'));

        await screen.pressByTestIdAsync('team-auth-entry-join');
        await expectAcceptedAs(accountScope, { token });

        // Success does not navigate on the person's behalf: opening the Team is
        // an explicit transition they choose from the success state.
        await waitForTestId(screen, 'team-auth-entry-admission-complete');
        expect(onAdmissionComplete).not.toHaveBeenCalled();
        await screen.pressByTestIdAsync('team-auth-entry-admission-complete-action');
        expect(onAdmissionComplete).toHaveBeenCalledWith({ outcome: 'joined', teamId: 'team-1' });
    });

    it('requires explicit Join for a server-held post-auth invitation continuation', async () => {
        entryScope = 'invitation';
        entryInvitationPreview = activePreview({ role: 'guest', recipientEmailMask: 'i•••@example.test' });
        authorityFetch.mockImplementation(async () => readyResponse('invitation', 'verification_required'));
        acceptHttpResponse.mockReturnValueOnce({ body: TeamInvitationAcceptResultV1Schema.parse({ outcome: 'joined', teamId: 'team-1' }) });
        const accountScope = Object.freeze({ serverId: homeId, accountId: 'account-1' });
        const continuation = Object.freeze({
            v: 1 as const,
            kind: 'post_auth_invitation' as const,
            reference: 'oauth_pending_exact_1',
            teamId: 'team-1',
        });
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{ continuation, accountScope }}
                target={target}
                onSelectAction={() => {}}
                onAdmissionComplete={() => {}}
                onRecoverIdentity={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-ready');
        expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(0);
        expect(screen.findByTestId('team-join-preview')).not.toBeNull();
        expect(screen.findByTestId('team-auth-entry-use-another-account')).not.toBeNull();
        expect(screen.getTextContent()).toContain('i•••@example.test');
        const entryRequest = authenticatedEntryRequests()[0]!.input as { scope: unknown };
        expect(entryRequest.scope).toEqual({ kind: 'invitation', continuation });

        await screen.pressByTestIdAsync('team-auth-entry-join');
        await expectAcceptedAs(accountScope, { continuation });
        await waitForTestId(screen, 'team-auth-entry-admission-complete');
    });

    it.each([
        ['account_inactive', 'teams.join.inactiveTitle'],
        ['email_mismatch', 'teams.join.mismatchTitle'],
        ['feature_unavailable', 'teams.join.updateRequiredTitle'],
    ] as const)('shows a reason and a recovery action when admission returns %s', async (outcome, title) => {
        entryScope = 'invitation';
        acceptHttpResponse.mockReturnValueOnce({ body: TeamInvitationAcceptResultV1Schema.parse({ outcome }) });
        const onRecoverIdentity = vi.fn();
        const screen = await renderScreen(<TeamAuthEntrySurface
            invitation={{ token: 'A'.repeat(43), accountScope: { serverId: homeId, accountId: 'account-1' } }}
            target={target} onSelectAction={() => {}} onAdmissionComplete={() => {}} onRecoverIdentity={onRecoverIdentity}
        />);
        await waitForTestId(screen, 'team-auth-entry-ready');
        await screen.pressByTestIdAsync('team-auth-entry-join');
        await waitForTestId(screen, `team-auth-entry-admission-${outcome}`);
        expect(screen.getTextContent()).toContain(t(title));
        expect(screen.findByTestId(`team-auth-entry-admission-${outcome}-reason`)).toBeTruthy();
        expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(1);
        await screen.pressByTestIdAsync(`team-auth-entry-admission-${outcome}-action`);
        if (outcome === 'feature_unavailable') {
            expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(1);
            expect(routerReplaceSpy).toHaveBeenCalledWith('/');
        } else {
            expect(onRecoverIdentity).toHaveBeenCalledTimes(1);
        }
    });

    it.each([undefined, 'expired'] as const)('withholds held-continuation Join without an active offer (%s)', async (state) => {
        entryScope = 'invitation';
        entryInvitationPreview = state ? activePreview({ state }) : undefined;
        const screen = await renderScreen(<TeamAuthEntrySurface
            invitation={{
                continuation: { v: 1, kind: 'post_auth_invitation', reference: 'oauth_pending_exact_1', teamId: 'team-1' },
                accountScope: { serverId: homeId, accountId: 'account-1' },
            }}
            target={target}
            onSelectAction={() => {}}
            onAdmissionComplete={() => {}}
        />);
        await waitForTestId(screen, 'team-auth-entry-ready');
        expect(screen.findByTestId('team-auth-entry-join')).toBeNull();
        expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(0);
    });

    it.each([200, 404] as const)('does not infer an old Home from an unreadable preview (%s)', async (status) => {
        entryScope = 'invitation';
        endpointFetch.mockImplementation(async (path: string) => String(path).includes('/team-invitations/preview')
            ? new Response(JSON.stringify({ malformed: true }), { status })
            : readyResponse('invitation'));
        const screen = await renderScreen(<TeamAuthEntrySurface
            invitation={{ token: 'G'.repeat(43), accountScope: { serverId: homeId, accountId: 'account-1' } }}
            target={target}
            onSelectAction={() => {}}
            onAdmissionComplete={() => {}}
        />);
        await waitForTestId(screen, 'team-auth-entry-ready');
        expect(screen.getTextContent()).not.toContain(t('teams.join.updateRequiredTitle'));
        expect(screen.findByTestId('team-auth-entry-join')).toBeNull();
    });

    it('offers explicit current-Account attachment or Account switching before accepting an addressed invitation', async () => {
        entryScope = 'invitation';
        previewResult = {
            outcome: 'ok',
            preview: activePreview({ recipientEmailMask: 'p•••@example.test' }),
        };
        authorityFetch.mockResolvedValueOnce(readyResponse('invitation', 'verification_required'));
        const onRecoverIdentity = vi.fn();
        const accountScope = Object.freeze({ serverId: homeId, accountId: 'account-1' });
        const token = 'G'.repeat(43);
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{ token, accountScope }}
                target={target}
                onSelectAction={() => {}}
                onRecoverIdentity={onRecoverIdentity}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-ready');
        await waitForTestId(screen, 'team-join-preview');

        expectEntryAccount(accountScope);
        expect(screen.findByTestId('team-auth-entry-join')).toBeTruthy();
        expect(screen.getTextContent()).toContain('Join with this Account');
        expect(screen.getTextContent())
            .toContain('p•••@example.test will be added as a verified address on this Account.');
        expect(screen.findByTestId('team-auth-entry-use-another-account')).toBeTruthy();
        expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(0);

        await screen.pressByTestIdAsync('team-auth-entry-use-another-account');
        expect(onRecoverIdentity).toHaveBeenCalledTimes(1);
        expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(0);
    });

    it('accepts the explicit current-Account choice and lets the Home attach the addressed mailbox atomically', async () => {
        entryScope = 'invitation';
        previewResult = {
            outcome: 'ok',
            preview: activePreview({ recipientEmailMask: 'p•••@example.test' }),
        };
        authorityFetch.mockResolvedValueOnce(readyResponse('invitation', 'verification_required'));
        acceptHttpResponse.mockReturnValueOnce({ body: TeamInvitationAcceptResultV1Schema.parse({ outcome: 'joined', teamId: 'team-1' }) });
        const accountScope = Object.freeze({ serverId: homeId, accountId: 'account-1' });
        const token = 'J'.repeat(43);
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{ token, accountScope }}
                target={target}
                onSelectAction={() => {}}
                onRecoverIdentity={() => {}}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-join');

        await screen.pressByTestIdAsync('team-auth-entry-join');

        await expectAcceptedAs(accountScope, { token });
        expect(await waitForTestId(screen, 'team-auth-entry-admission-complete')).toBeTruthy();
    });

    // The deferred admission approval runs on the real approval lifecycle in
    // `TeamAuthEntrySurface.approval.test.tsx`.

    it('offers recovery back to the current Account without accepting the invitation', async () => {
        entryScope = 'invitation';
        const onUseCurrentAccount = vi.fn();
        const token = 'U'.repeat(43);
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{ token }}
                target={target}
                onSelectAction={() => {}}
                onUseCurrentAccount={onUseCurrentAccount}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-use-current-account');

        await screen.pressByTestIdAsync('team-auth-entry-use-current-account');

        expect(onUseCurrentAccount).toHaveBeenCalledTimes(1);
        expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(0);
    });

    it('opens an invitation Team directly when the authenticated producer proves effective membership', async () => {
        entryScope = 'invitation';
        // The person's own accept used the link up.
        previewResult = { outcome: 'ok', preview: activePreview({ state: 'accepted' }) };
        authorityFetch.mockResolvedValueOnce(new Response(JSON.stringify({
            v: 1,
            state: 'already_member',
            scope: { kind: 'invitation' },
            home: { serverId: 'srv_team-home', displayName: 'Acme Home', storageMode: 'plain' },
            account: { firstName: 'Alice', lastName: 'Chen', username: 'alice', avatarUrl: null },
            team: { teamId: 'team-1', name: 'Acme Team', logo: null },
            actions: [{ kind: 'continue' }],
            autoRedirect: null,
        }), { status: 200 }));
        const onAdmissionComplete = vi.fn();
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{
                    token: 'K'.repeat(43),
                    accountScope: { serverId: homeId, accountId: 'account-1' },
                }}
                target={target}
                onSelectAction={() => {}}
                onAdmissionComplete={onAdmissionComplete}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-continue');

        expect(screen.getTextContent()).toContain('Open Acme Team');
        await vi.waitFor(() => expect(home.requestsFor(PREVIEW_PATH)).toHaveLength(1));
        // A member needs no new link, so the page doesn't say this one is used.
        expect(screen.findAll((node) => String(node.props.testID ?? '').startsWith('team-join-preview'))).toHaveLength(0);
        expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(0);
        await screen.pressByTestIdAsync('team-auth-entry-continue');
        expect(onAdmissionComplete).toHaveBeenCalledWith({ outcome: 'already_member', teamId: 'team-1' });
        expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(0);
    });

    it('keeps matching-address invitation acceptance concise', async () => {
        entryScope = 'invitation';
        previewResult = {
            outcome: 'ok',
            preview: activePreview({ recipientEmailMask: 'p•••@example.test' }),
        };
        authorityFetch.mockResolvedValueOnce(readyResponse('invitation', 'already_verified'));
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{
                    token: 'H'.repeat(43),
                    accountScope: { serverId: homeId, accountId: 'account-1' },
                }}
                target={target}
                onSelectAction={() => {}}
                onRecoverIdentity={() => {}}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-ready');

        expect(screen.findByTestId('team-auth-entry-join')).toBeTruthy();
        expect(screen.findAllByTestId('team-auth-entry-join-subtitle')).toHaveLength(0);
        expect(screen.findAllByTestId('team-auth-entry-use-another-account')).toHaveLength(0);
    });

    it('answers an open invitation with Join or Not now, and Not now leaves without accepting', async () => {
        entryScope = 'invitation';
        const onBack = vi.fn();
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{ token: 'N'.repeat(43), accountScope: { serverId: homeId, accountId: 'account-1' } }}
                target={target}
                onBack={onBack}
                onSelectAction={() => {}}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-join');

        await screen.pressByTestIdAsync('team-auth-entry-not-now');
        expect(onBack).toHaveBeenCalledTimes(1);
        expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(0);
    });

    // FO-FR-1: Join said "Joining" and refused presses, but its button never showed the shared busy state.
    it('shows Join busy through the shared action while the Home answers', async () => {
        entryScope = 'invitation';
        let release!: () => void;
        const answered = new Promise<void>((resolve) => { release = resolve; });
        acceptHttpResponse.mockReturnValueOnce({
            body: TeamInvitationAcceptResultV1Schema.parse({ outcome: 'joined', teamId: 'team-1' }),
            respondAfter: answered,
        });
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{ token: 'J'.repeat(43), accountScope: { serverId: homeId, accountId: 'account-1' } }}
                target={target}
                onBack={() => {}}
                onSelectAction={() => {}}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-join');
        await act(async () => {
            screen.pressByTestId('team-auth-entry-join');
            await Promise.resolve();
        });
        await vi.waitFor(() => expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(1));
        expect(screen.findByTestId('team-auth-entry-join')?.props.accessibilityState).toMatchObject({ busy: true });
        await act(async () => release());
    });

    it('says only "Signed in" for a signed-in Account the Home gives no name', async () => {
        entryScope = 'invitation';
        authorityFetch.mockImplementation(async () => readyResponse('invitation', undefined, {
            firstName: null, lastName: null, username: null, avatarUrl: null,
        }));
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{ token: 'U'.repeat(43), accountScope: { serverId: homeId, accountId: 'account-1' } }}
                target={target}
                onSelectAction={() => {}}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-account-label');
        const identity = [screen.findByTestId('team-auth-entry-account-label')?.props.children].flat().join('');
        expect(identity).toBe(t('teams.entry.signedIn'));
        expect(screen.getTextContent()).not.toContain(t('accountDisplay.yours'));
    });

    it('withholds the confirmation and states the reason for a terminal invitation', async () => {
        entryScope = 'invitation';
        previewResult = { outcome: 'ok', preview: activePreview({ state: 'revoked' }) };
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{
                    token: 'D'.repeat(43),
                    accountScope: { serverId: homeId, accountId: 'account-1' },
                }}
                target={target}
                onSelectAction={() => {}}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-join-preview-terminal-revoked');

        // Confirming something the Home has already retired would burn a press on
        // an answer the preview already gave.
        expect(screen.findByTestId('team-auth-entry-join')).toBeNull();
        expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(0);
        // The preview explains the retired link; the page does not also ask the signed-in person to sign in.
        expect(screen.getTextContent()).not.toContain(t('teams.entry.readyStatus'));
    });

    it('states the Guest restriction and the plain-storage disclosure the Home published', async () => {
        entryScope = 'invitation';
        previewResult = {
            outcome: 'ok',
            preview: activePreview({
                role: 'guest',
                home: { serverId: 'srv_team-home', displayName: 'home.example.test', storageMode: 'plain', hosting: null },
                recipientEmailMask: 'a\u2026e@example.test',
            }),
        };
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{
                    token: 'E'.repeat(43),
                    accountScope: { serverId: homeId, accountId: 'account-1' },
                }}
                target={target}
                onSelectAction={() => {}}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-join-preview');

        expect(screen.getTextContent()).toContain(t('teams.join.guestNotice', {
            team: activePreview().team.name,
        }));
        expect(screen.getTextContent()).toContain(t('teams.join.plainStorageNotice'));
        expect(screen.getTextContent()).toContain('a\u2026e@example.test');
        expect(screen.findByTestId('team-auth-entry-join')).toBeTruthy();
        expect(screen.getTextContent()).not.toContain(t('teams.join.personalHomeNotice'));
    });

    it('offers another Account on a Team page when the Home says the current one is wrong', async () => {
        // Outside an invitation the surface had no way to act on the Home's
        // switch offer, so somebody signed in as the wrong Account was shown a
        // list of sign-in methods their current credential had already used.
        entryScope = 'team';
        const onRecoverIdentity = vi.fn();
        endpointFetch.mockImplementation(async () => readyResponse('team', undefined, undefined, 'Acme Home', [{
            kind: 'authenticate',
            methodId: 'home-password',
            action: 'login',
            mode: 'keyed',
            origin: 'home',
            presentation: { displayName: 'Password' },
        }, { kind: 'switch_account' }]));
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                teamId="team-1"
                target={target}
                onRecoverIdentity={onRecoverIdentity}
                onSelectAction={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-ready');

        await screen.pressByTestIdAsync('team-auth-entry-use-another-account');
        expect(onRecoverIdentity).toHaveBeenCalledOnce();
    });

    it('asks a member meeting the Team sign-in rule only for the sign-ins this Team accepts, and says which', async () => {
        // A member whose current sign-in this Team does not accept needs their key, not a new Account or another one.
        entryScope = 'team';
        const keyLogin = { kind: 'authenticate', methodId: 'key_challenge', action: 'login', mode: 'keyed', origin: 'home',
            presentation: { displayName: 'Recovery key' } };
        const actions = [keyLogin, { ...keyLogin, action: 'provision' }, { kind: 'switch_account' }];
        endpointFetch.mockImplementation(async () => readyResponse('team', undefined, undefined, 'Acme Home', actions));
        authorityFetch.mockImplementation(async () => readyResponse('team', undefined, undefined, 'Acme Home', actions));
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                teamId="team-1"
                target={target}
                accountScope={{ serverId: homeId, accountId: 'account-1' }}
                purpose="sign_in_rule"
                onContinue={() => {}}
                onRecoverIdentity={() => {}}
                onSelectAction={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-ready');
        expect(screen.findByTestId('team-auth-entry-action:key_challenge:login')
            ?? screen.findByTestId('team-auth-entry-action:key_challenge')).not.toBeNull();
        expect(screen.findByTestId('team-auth-entry-action:key_challenge:provision')).toBeNull();
        expect(screen.findByTestId('team-auth-entry-use-another-account')).toBeNull();
        expect(screen.getTextContent()).toContain(t('teams.errors.signInRequired', { methods: t('teams.errors.signInMethodRecoveryKey') }));
    });

    it('opens the one accepted sign-in in place for a member meeting the rule, under one identity line that names the Home', async () => {
        // One accepted method is not a choice: its form opens on this page, under the same Team, Account and Home.
        entryScope = 'team';
        const keyLogin = { kind: 'authenticate', methodId: 'key_challenge', action: 'login', mode: 'keyed', origin: 'home',
            presentation: { displayName: 'Recovery key' } };
        const account = { firstName: 'Maya', lastName: 'Lindqvist', username: null, avatarUrl: null };
        const actions = [keyLogin, { ...keyLogin, action: 'provision' }, { kind: 'switch_account' }];
        endpointFetch.mockImplementation(async () => readyResponse('team', undefined, account, 'Acme Home', actions));
        authorityFetch.mockImplementation(async () => readyResponse('team', undefined, account, 'Acme Home', actions));
        const chosen: string[] = [];
        const { View } = await import('react-native');
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                teamId="team-1"
                target={target}
                accountScope={{ serverId: homeId, accountId: 'account-1' }}
                purpose="sign_in_rule"
                onContinue={() => {}}
                onRecoverIdentity={() => {}}
                onSelectAction={() => {}}
                renderChosenMethod={(selection) => {
                    chosen.push(`${selection.action.methodId}:${selection.action.action}`);
                    return <View testID="team-auth-entry-chosen-method" />;
                }}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-chosen-method');
        expect(chosen.at(-1)).toBe('key_challenge:login');
        expect(screen.findByTestId('team-auth-entry-action:key_challenge')).toBeNull();
        expect(screen.findByTestId('team-auth-entry-action:key_challenge:login')).toBeNull();
        const identity = [screen.findByTestId('team-auth-entry-account-label')?.props.children].flat().join('');
        expect(identity).toContain(t('teams.entry.signedInTo', { account: 'Maya Lindqvist' }));
        expect(identity).toContain('Acme Home');
    });

    it('states the personal-hosting consequence only when the Home published that purpose', async () => {
        entryScope = 'invitation';
        previewResult = {
            outcome: 'ok',
            preview: activePreview({
                home: { serverId: 'srv_team-home', displayName: 'home.example.test', storageMode: null, hosting: 'personal' },
            }),
        };
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{
                    token: 'F'.repeat(43),
                    accountScope: { serverId: homeId, accountId: 'account-1' },
                }}
                target={target}
                onSelectAction={() => {}}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-join-preview');

        // A Personal Home runs on somebody's own computer, so it can be offline
        // when this person tries to work. That is a consequence of joining, and
        // the Home publishes it as a runtime purpose rather than leaving the
        // joiner to guess it from the address.
        expect(screen.getTextContent()).toContain(t('teams.join.personalHomeNotice'));
    });

    it.each([
        { outcome: 'seat_pending', teamId: 'team-1', requestId: 'request-1' },
        { outcome: 'seat_request_conflict' },
    ] as const)('says the join waits for a seat and offers no second Join ($outcome)', async (answer) => {
        entryScope = 'invitation';
        acceptHttpResponse.mockReturnValueOnce({ body: TeamInvitationAcceptResultV1Schema.parse(answer) });
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{ token: 'B'.repeat(43), accountScope: { serverId: homeId, accountId: 'account-1' } }}
                target={target}
                onSelectAction={() => {}}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-ready');
        await screen.pressByTestIdAsync('team-auth-entry-join');
        expect(screen.findByTestId('team-auth-entry-join')).toBeNull();
        expect(screen.getTextContent()).toContain(t('teams.billing.requestedTitle'));
    });

    it('keeps invitation terminal outcomes distinct and never admits through another Home scope', async () => {
        entryScope = 'invitation';
        acceptHttpResponse.mockReturnValueOnce({ body: TeamInvitationAcceptResultV1Schema.parse({ outcome: 'revoked' }) });
        const token = 'B'.repeat(43);
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{
                    token,
                    accountScope: { serverId: homeId, accountId: 'account-1' },
                }}
                target={target}
                onSelectAction={() => {}}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-ready');
        await screen.pressByTestIdAsync('team-auth-entry-join');
        expect(screen.findByTestId('team-auth-entry-admission-revoked')).toBeTruthy();
        const authEntriesBeforeMismatchedScope = authEntryCalls().length;

        standardCleanup();
        const mismatched = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{
                    token,
                    accountScope: { serverId: 'another-home', accountId: 'account-1' },
                }}
                target={target}
                onSelectAction={() => {}}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(mismatched, 'team-auth-entry-unavailable');
        expect(authEntryCalls()).toHaveLength(authEntriesBeforeMismatchedScope);
        expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(1);
    });

    it('recovers from an admission result that names a different Team by reloading the exact entry', async () => {
        entryScope = 'invitation';
        acceptHttpResponse.mockReturnValueOnce({ body: TeamInvitationAcceptResultV1Schema.parse({ outcome: 'joined', teamId: 'team-other' }) });
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{
                    token: 'M'.repeat(43),
                    accountScope: { serverId: homeId, accountId: 'account-1' },
                }}
                target={target}
                onSelectAction={() => {}}
                onAdmissionComplete={() => {}}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-ready');
        await screen.pressByTestIdAsync('team-auth-entry-join');

        expect(screen.findByTestId('team-auth-entry-admission-incompatible-action')).toBeTruthy();
        const requestsBeforeRetry = authEntryCalls().length;
        await screen.pressByTestIdAsync('team-auth-entry-admission-incompatible-action');
        await waitForTestId(screen, 'team-auth-entry-ready');
        expect(authEntryCalls().length).toBeGreaterThan(requestsBeforeRetry);
        expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(1);
    });

    it('retries an outcome-unknown invitation acceptance without requiring a second Join confirmation', async () => {
        entryScope = 'invitation';
        // The request crosses the network before its response is lost; real
        // transport classification must produce outcome_unknown and permit recovery.
        acceptHttpResponse
            .mockReturnValueOnce({ dispatchThenFail: true })
            .mockReturnValueOnce({ body: TeamInvitationAcceptResultV1Schema.parse({ outcome: 'already_member', teamId: 'team-1' }) });
        const onAdmissionComplete = vi.fn();
        const screen = await renderScreen(
            <TeamAuthEntrySurface
                invitation={{
                    token: 'C'.repeat(43),
                    accountScope: { serverId: homeId, accountId: 'account-1' },
                }}
                target={target}
                onSelectAction={() => {}}
                onAdmissionComplete={onAdmissionComplete}
            />,
        );
        await waitForTestId(screen, 'team-auth-entry-ready');
        await screen.pressByTestIdAsync('team-auth-entry-join');
        const unknown = await waitForTestId(screen, 'team-auth-entry-admission-failure-outcome_unknown');
        expect(unknown.props.accessibilityLiveRegion).toBe('polite');
        expect(screen.getTextContent()).toContain('We could not confirm whether you joined');
        await screen.pressByTestIdAsync('team-auth-entry-admission-failure-outcome_unknown-action');

        expect(home.requestsFor(ACCEPT_PATH)).toHaveLength(2);
        await waitForTestId(screen, 'team-auth-entry-admission-complete');
        await screen.pressByTestIdAsync('team-auth-entry-admission-complete-action');
        expect(onAdmissionComplete).toHaveBeenCalledWith({
            outcome: 'already_member',
            teamId: 'team-1',
        });
    });

    describe('account-service sign-in handoff', () => {

        it('hands off to the Home-named account service instead of offering only local methods', async () => {
            entrySignInService = {
                v: 1,
                mode: 'external',
                endpoint: 'https://accounts.example.test',
                expectedServerIdentityId: 'srv_accounts',
            };
            accountServiceAvailable = true;
            const screen = await renderScreen(
                <TeamAuthEntrySurface target={target} teamId="team-1" onSelectAction={vi.fn()} />,
            );
            await waitForTestId(screen, 'team-auth-entry-account-service');
            expect(screen.findByTestId('team-auth-entry-sign-in-service-origin')).toBeTruthy();
            expect(screen.getTextContent()).toContain('Acme Accounts');
            const card = screen.tree.root.findAll(
                (node) => (node.props as { testID?: unknown }).testID === 'team-auth-entry-account-service'
                    && typeof (node.props as { title?: unknown }).title === 'string',
                { deep: true },
            ).at(0)?.props as { title: string; onPress: () => void };
            expect(card.title).toBe(t('teams.entry.continueWith', { method: 'Acme Accounts' }));

            await act(async () => { card.onPress(); });
            expect(routerPushSpy).toHaveBeenCalledWith(expect.objectContaining({
                pathname: '/homes/sign-in',
            }));
            // The Home's own methods stay available; the handoff is an addition,
            // never a narrowing of what this page offers.
            expect(screen.findByTestId('team-auth-entry-action:home-password')).toBeTruthy();
        });

        it('says the Home-named account service is unreachable instead of silently offering nothing, and retries it', async () => {
            entrySignInService = {
                v: 1,
                mode: 'external',
                endpoint: 'https://accounts.example.test',
                expectedServerIdentityId: 'srv_accounts',
            };
            // The Home still names the service; only the service's own probe fails.
            accountServiceAvailable = false;
            const screen = await renderScreen(
                <TeamAuthEntrySurface target={target} teamId="team-1" onSelectAction={vi.fn()} />,
            );
            await waitForTestId(screen, 'team-auth-entry-account-service-unavailable');
            expect(screen.findByTestId('team-auth-entry-sign-in-service-origin')).toBeTruthy();
            expect(screen.getTextContent()).toContain('accounts.example.test');
            // The Home's own methods stay available beside the statement.
            expect(screen.findByTestId('team-auth-entry-action:home-password')).toBeTruthy();

            const notice = screen.tree.root.findAll(
                (node) => (node.props as { testID?: unknown }).testID === 'team-auth-entry-account-service-unavailable'
                    && typeof (node.props as { onPress?: unknown }).onPress === 'function',
                { deep: true },
            ).at(0)?.props as { title: string; onPress: () => void };
            expect(notice.title).toBe(t('welcome.signInServiceUnavailableTitle'));

            accountServiceAvailable = true;
            await act(async () => { notice.onPress(); });
            await waitForTestId(screen, 'team-auth-entry-account-service');
        });

        it('offers no handoff when the Home signs Accounts in itself', async () => {
            entrySignInService = { v: 1, mode: 'self' };
            accountServiceAvailable = true;
            const screen = await renderScreen(
                <TeamAuthEntrySurface target={target} teamId="team-1" onSelectAction={vi.fn()} />,
            );
            await waitForTestId(screen, 'team-auth-entry-action:home-password');
            expect(screen.findByTestId('team-auth-entry-account-service')).toBeNull();
            expect(screen.findByTestId('team-auth-entry-sign-in-service-origin')).toBeNull();
        });
    });
});
