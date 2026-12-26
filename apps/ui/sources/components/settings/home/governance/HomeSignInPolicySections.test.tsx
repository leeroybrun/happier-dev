import * as React from 'react';
import { act } from 'react-test-renderer';
import { HomeGovernancePolicyProjectionV1Schema, type HomeGovernanceProjectionV1 } from '@happier-dev/protocol/home/governance';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Imported from their own testkit modules rather than the `@/dev/testkit` barrel, for the reason
 * `HomeAuthenticationPolicySections.test.tsx` states: the barrel would bind the real transports
 * before `installHomeGovernanceBoundaries` replaces the network leaf.
 */
import { standardCleanup } from '@/dev/testkit/cleanup/standardCleanup';
import { homeGovernanceProjectionFixture } from '@/dev/testkit/fixtures/homeGovernanceFixtures';
import {
    createHomeGovernanceHarness,
    installHomeGovernanceBoundaries,
    waitForHomeGovernance,
} from '@/dev/testkit/harness/homeGovernanceHarness';
import { renderScreen } from '@/dev/testkit/render/renderScreen';
import type { HomeAdministrationContext } from './homeAdministrationContext';

import { installSettingsViewCommonModuleMocks } from '../../settingsViewTestHelpers';

const routerPush = vi.hoisted(() => vi.fn());
installSettingsViewCommonModuleMocks({
    storage: 'real',
    router: async () => {
        const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
        return createExpoRouterMock({ router: { push: routerPush } }).module;
    },
});
// The generated bundled-artifact inventory is an unrelated build product absent from remote
// source mirrors; the empty projection keeps this suite on the real Action path.
vi.mock('@/sync/domains/plugins/availability/generatedBundledPluginUiArtifacts', () => ({
    BUNDLED_PLUGIN_UI_APP_ARTIFACTS: [],
    BUNDLED_PLUGIN_UI_APP_DECLARATIONS: [],
}));

const harness = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(harness);
const { storage } = await import('@/sync/domains/state/storage');
const { Modal } = await import('@/modal');
const { SignInPolicyEditor } = await import('./HomeSignInPolicySections');

const POLICY_PATH = '/v1/home/policy/set';

type Options = HomeGovernanceProjectionV1['authenticationOptions'];
type Authentication = HomeGovernanceProjectionV1['policy']['authentication'];

function renderedControlIsDisabled(control: { props: Record<string, unknown> } | null): boolean {
    const props = control?.props;
    const accessibilityState = props?.accessibilityState as { disabled?: boolean } | undefined;
    return props?.disabled === true || props?.['aria-disabled'] === true || accessibilityState?.disabled === true;
}

function renderedTabIsSelected(control: { props: Record<string, unknown> } | null): boolean {
    const props = control?.props;
    const accessibilityState = props?.accessibilityState as { checked?: boolean } | undefined;
    return props?.['aria-checked'] === true || accessibilityState?.checked === true;
}

const BASE_OPTIONS: Options = {
    methods: [
        { id: 'key_challenge', displayName: 'Recovery key', actions: [{ id: 'login', enabled: true, mode: 'keyed' }] },
        { id: 'github', displayName: 'GitHub', actions: [] },
    ],
    permittedAccountModes: ['e2ee'],
    recommendedProvisioningMode: 'e2ee',
    signInService: { deploymentMode: 'self', canDisable: true },
};

const NARROWED: Authentication = {
    status: 'narrowed',
    enabledMethodIds: ['key_challenge'],
    permittedAccountModes: ['e2ee'],
    recommendedProvisioningMode: null,
    admission: 'invitation_only',
    signInServiceDisabled: false,
};

async function renderEditor(input: Readonly<{
    options?: Partial<Options>;
    authentication?: Authentication;
    revision?: number;
    refresh?: () => void;
    mutationsAvailable?: boolean;
}> = {}) {
    const serverId = await harness.addHome({ name: 'Home A', serverUrl: 'https://home-a.example', accountId: 'owner' });
    const projection = homeGovernanceProjectionFixture({
        authenticationOptions: { ...BASE_OPTIONS, ...input.options },
        policy: {
            ...homeGovernanceProjectionFixture().policy,
            revision: input.revision ?? 6,
            authentication: input.authentication ?? NARROWED,
        },
    });
    harness.answer(serverId, '/v1/home/governance/get', { body: projection });
    const context: HomeAdministrationContext = {
        scope: { serverId, accountId: 'owner' },
        homeName: 'Home A',
        projection,
        mutationsAvailable: input.mutationsAvailable ?? true,
        approvalPending: false,
        refresh: input.refresh ?? vi.fn(),
    };
    /** Hosts that asked to be brought into view; Save sits at the bottom of the page, its answer at the row. */
    const revealed: string[] = [];
    const screen = await renderScreen(<SignInPolicyEditor context={context} />, {
        createNodeMock: (element) => {
            const testID = element.props.testID;
            return typeof testID === 'string' && testID.endsWith('.host') ? { scrollIntoView: () => { revealed.push(testID); } } : null;
        },
    });
    return { screen, serverId, projection, revealed };
}

beforeEach(async () => {
    routerPush.mockClear();
    await harness.reset();
    storage.setState({ settingsScope: null, settings: {} as never });
    vi.mocked(Modal.confirm).mockReset();
    vi.mocked(Modal.confirm).mockResolvedValue(false);
    vi.mocked(Modal.alertAsync).mockClear();
});
afterEach(() => {
    standardCleanup();
});

type RenderedNode = Readonly<{ children: ReadonlyArray<RenderedNode | string> }>;

/** Every string rendered under a node: what the person actually reads. */
function textUnder(node: RenderedNode | null): string {
    if (!node) return '';
    return node.children.map((child) => (typeof child === 'string' ? child : textUnder(child))).join('|');
}

/** After the Home's answer the card is a few renders away; anything longer is a missing card, not a slow host. */
const CARD_WAIT = { timeout: 5_000, interval: 20 } as const;

describe('SignInPolicyEditor', () => {
    it('disables the inherited admission selector when Home mutations are unavailable', async () => {
        const { screen } = await renderEditor({ authentication: { status: 'inherited' }, mutationsAvailable: false });
        expect(renderedControlIsDisabled(screen.findHostByTestId('home-policy-auth-admission-trigger'))).toBe(true);
        expect(screen.findByTestId('home-policy-auth-save')).toBeNull();
    });

    it('saves a narrowing in one revision-guarded write without asking', async () => {
        const { screen, serverId, projection } = await renderEditor();
        harness.answer(serverId, POLICY_PATH, { body: HomeGovernancePolicyProjectionV1Schema.parse({ ...projection.policy, revision: 7 }) });

        // No idle Save row: it appears with the first edit.
        const { runGuardedNavigation } = await import('@/utils/navigation/runGuardedNavigation');
        expect(screen.findByTestId('home-policy-auth-save')).toBeNull();
        expect(screen.findByTestId('home-policy-auth-cancel')).toBeNull();
        await screen.pressByTestIdAsync('home-policy-auth-admission:closed');
        expect(renderedTabIsSelected(screen.findByTestId('home-policy-auth-admission:closed'))).toBe(true);
        vi.mocked(Modal.alert).mockImplementationOnce((_title, _message, buttons) => {
            buttons?.find((button) => button.style === 'cancel')?.onPress?.();
        });
        const leave = vi.fn();
        await act(async () => { await runGuardedNavigation(leave); });
        expect(leave).not.toHaveBeenCalled();
        await screen.pressByTestIdAsync('home-policy-auth-save');

        await waitForHomeGovernance(() => expect(harness.requestsFor(POLICY_PATH)).toHaveLength(1));
        expect(harness.requestsFor(POLICY_PATH)[0]?.input).toEqual({
            expectedRevision: 6,
            authenticationPolicy: {
                v: 1,
                enabledMethodIds: ['key_challenge'],
                permittedAccountModes: ['e2ee'],
                admission: 'closed',
                signInService: null,
            },
        });
        expect(vi.mocked(Modal.confirm)).not.toHaveBeenCalled();
    });

    it('asks inline before anyone may create an account, then resends the same document confirmed', async () => {
        const { screen, serverId, projection } = await renderEditor();
        harness.answer(serverId, POLICY_PATH, {
            select: (input) => ((input as { confirmWidening?: unknown }).confirmWidening === true
                ? { body: HomeGovernancePolicyProjectionV1Schema.parse({ ...projection.policy, revision: 7 }) }
                : { status: 409, body: { error: 'home_policy_widening_unconfirmed' } }),
        });

        await screen.pressByTestIdAsync('home-policy-auth-admission:self_service');
        await screen.pressByTestIdAsync('home-policy-auth-save');

        // The confirmation is the page's own inline card under the row it widens (lab `hcPolicies-W`), not a dialog.
        // Once the Home has answered, the card follows within a few renders: a bounded wait, so a missing or
        // misplaced card fails on this assertion instead of the test deadline.
        await waitForHomeGovernance(() => expect(harness.requestsFor(POLICY_PATH).length).toBeGreaterThan(0));
        await vi.waitFor(() => expect(screen.findByTestId('home-policy-auth-widening:admission')).not.toBeNull(), CARD_WAIT);
        expect(vi.mocked(Modal.confirm)).not.toHaveBeenCalled();
        const card = textUnder(screen.findByTestId('home-policy-auth-widening:admission'));
        expect(card).toContain('homeGovernance.signInPolicy.widening.titleAnyone');
        expect(card).toContain('homeGovernance.signInPolicy.widening.exposureAnyone');
        expect(harness.requestsFor(POLICY_PATH)).toHaveLength(1);

        await screen.pressByTestIdAsync('home-policy-auth-widening-confirm');
        await waitForHomeGovernance(() => expect(harness.requestsFor(POLICY_PATH)).toHaveLength(2));
        const [refused, confirmed] = harness.requestsFor(POLICY_PATH);
        const document = {
            v: 1,
            enabledMethodIds: ['key_challenge'],
            permittedAccountModes: ['e2ee'],
            admission: 'self_service',
            signInService: null,
        };
        expect(refused?.input).toEqual({ expectedRevision: 6, authenticationPolicy: document });
        expect(confirmed?.input).toEqual({ expectedRevision: 6, authenticationPolicy: document, confirmWidening: true });
        await waitForHomeGovernance(() => expect(screen.findByTestId('home-policy-auth-widening:admission')).toBeNull());
    });

    it('keeps the draft untouched when the owner decides against letting anyone in', async () => {
        const { screen, serverId, revealed } = await renderEditor();
        harness.answer(serverId, POLICY_PATH, { status: 409, body: { error: 'home_policy_widening_unconfirmed' } });

        await screen.pressByTestIdAsync('home-policy-auth-admission:self_service');
        await screen.pressByTestIdAsync('home-policy-auth-save');

        await waitForHomeGovernance(() => expect(harness.requestsFor(POLICY_PATH).length).toBeGreaterThan(0));
        await vi.waitFor(() => expect(screen.findByTestId('home-policy-auth-widening:admission')).not.toBeNull(), CARD_WAIT);
        expect(revealed).toEqual(['home-policy-auth-save.host', 'home-policy-auth-widening:admission.host']);
        await screen.pressByTestIdAsync('home-policy-auth-widening-cancel');
        await waitForHomeGovernance(() => expect(renderedControlIsDisabled(screen.findByTestId('home-policy-auth-save'))).toBe(false));
        // Declining writes nothing more and says nothing more: the owner chose not to.
        expect(screen.findByTestId('home-policy-auth-widening:admission')).toBeNull();
        expect(harness.requestsFor(POLICY_PATH)).toHaveLength(1);
        expect(vi.mocked(Modal.alertAsync)).not.toHaveBeenCalled();
        expect(renderedTabIsSelected(screen.findByTestId('home-policy-auth-admission:self_service'))).toBe(true);
    });

    it('shows a method the deployment fixes read-only with its key, and leads one that needs its sign-in app to where it is set', async () => {
        const { screen } = await renderEditor({
            options: {
                methods: [
                    { id: 'key_challenge', displayName: 'Recovery key', actions: [{ id: 'login', enabled: true, mode: 'keyed' }] },
                    { id: 'mtls', displayName: 'Device certificates (mTLS)', actions: [], fixedBy: 'HAPPIER_FEATURE_AUTH_MTLS__ENABLED' },
                    { id: 'github', displayName: 'GitHub', actions: [], unavailable: { requires: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'] } },
                ],
            },
            authentication: { ...NARROWED, enabledMethodIds: ['key_challenge', 'mtls', 'github'] },
        });

        expect(screen.findByTestId('home-policy-auth-method:mtls-switch')?.props.disabled).toBe(true);
        expect(screen.findByTestId('home-policy-auth-method:mtls-switch')?.props.value).toBe(false);
        expect(screen.findByTestId('home-policy-auth-method:mtls.fixed-key:0')?.children).toEqual(['HAPPIER_FEATURE_AUTH_MTLS__ENABLED']);
        expect(screen.getTextContent()).not.toMatch(/fixedBy(Deployment)?\(/);
        // GitHub's credentials are Home-editable: no deployment sentence and no env keys, a link to
        // the row that sets them instead (DR-03, lab `hcPolicies-R`).
        expect(screen.findByTestId('home-policy-auth-method:github.unavailable-key:0')).toBeNull();
        expect(screen.getTextContent()).not.toContain('GITHUB_CLIENT_ID');
        expect(screen.getTextContent()).toContain('homeGovernance.signInPolicy.needsGithubApp');
        await screen.pressByTestIdAsync('home-policy-auth-method:mtls');
        expect(routerPush).not.toHaveBeenCalled();
        expect(screen.findByTestId('home-policy-auth-method:mtls-switch')?.props.value).toBe(false);
        screen.findByTestId('home-policy-auth-method:github')?.props.onPress();
        expect(routerPush).toHaveBeenCalledWith(expect.stringMatching(
            /\/sign-in-providers\?setting=homeAdministration\.signInProviders\.githubSignIn$/,
        ));
    });

    it('uses the sign-in names for built-in methods, keeps the provider name and leads to certificate setup', async () => {
        const { screen } = await renderEditor({
            options: {
                methods: [
                    { id: 'key_challenge', displayName: 'Device key', actions: [{ id: 'login', enabled: true, mode: 'keyed' }] },
                    { id: 'mtls', displayName: 'Certificate', actions: [], unavailable: { requires: ['HAPPIER_FEATURE_AUTH_MTLS__TRUST_FORWARDED_HEADERS'] } },
                    { id: 'email_password', displayName: 'Email and password', actions: [{ id: 'login', enabled: true, mode: 'either' }] },
                    { id: 'studio', displayName: 'Studio SSO', actions: [{ id: 'login', enabled: true, mode: 'keyless' }] },
                ],
            },
        });

        expect(textUnder(screen.findByTestId('home-policy-auth-method:key_challenge'))).toContain('addFlows.signInKeyTitle');
        expect(textUnder(screen.findByTestId('home-policy-auth-method:mtls'))).toContain('addFlows.signInCertificateTitle');
        expect(textUnder(screen.findByTestId('home-policy-auth-method:email_password'))).toContain('addFlows.signInEmailTitle');
        expect(textUnder(screen.findByTestId('home-policy-auth-method:studio'))).toContain('Studio SSO');
        expect(screen.getTextContent()).toContain('homeGovernance.signInPolicy.needsCertificateSetup');
        expect(screen.getTextContent()).not.toContain('homeGovernance.signInPolicy.methodUnavailable');
        expect(screen.getTextContent()).not.toContain('HAPPIER_FEATURE_AUTH_MTLS__');
        expect(screen.findByTestId('home-policy-auth-method:mtls-switch')).toBeNull();
        screen.findByTestId('home-policy-auth-method:mtls')?.props.onPress();
        expect(routerPush).toHaveBeenCalledWith(expect.stringMatching(
            /\/sign-in-providers\?setting=homeAdministration\.signInProviders\.certificate$/,
        ));
    });

    it('lets a method that is on but no longer works be turned off', async () => {
        const { screen, serverId, projection } = await renderEditor({
            options: {
                methods: [
                    { id: 'key_challenge', displayName: 'Recovery key', actions: [{ id: 'login', enabled: true, mode: 'keyed' }] },
                    { id: 'github', displayName: 'GitHub', actions: [], unavailable: { requires: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'] } },
                ],
            },
            authentication: { ...NARROWED, enabledMethodIds: ['key_challenge', 'github'] },
        });
        harness.answer(serverId, POLICY_PATH, { body: HomeGovernancePolicyProjectionV1Schema.parse({ ...projection.policy, revision: 7 }) });
        const github = () => screen.findByTestId('home-policy-auth-method:github-switch');
        expect(github()?.props.value).toBe(true);
        expect(renderedControlIsDisabled(github())).toBe(false);

        await act(async () => { github()?.props.onValueChange(false); });
        expect(github()?.props.value).toBe(false);
        await screen.pressByTestIdAsync('home-policy-auth-save');
        await waitForHomeGovernance(() => expect(harness.requestsFor(POLICY_PATH)).toHaveLength(1));
        expect((harness.requestsFor(POLICY_PATH)[0]?.input as { authenticationPolicy: { enabledMethodIds: string[] } })
            .authenticationPolicy.enabledMethodIds).toEqual(['key_challenge']);
    });

    it('brings Save into view at the first edit and leaves the page still for the next ones', async () => {
        const { screen, revealed } = await renderEditor();
        expect(revealed).toEqual([]);
        await screen.pressByTestIdAsync('home-policy-auth-admission:closed');
        expect(revealed).toEqual(['home-policy-auth-save.host']);
        await screen.pressByTestIdAsync('home-policy-auth-admission:self_service');
        await screen.pressByTestIdAsync('home-policy-auth-admission:closed');
        expect(revealed).toHaveLength(1);
        await screen.pressByTestIdAsync('home-policy-auth-cancel');
        await screen.pressByTestIdAsync('home-policy-auth-admission:closed');
        expect(revealed).toHaveLength(2);
    });

    it.each([
        { code: 'home_policy_certificate_required_by_team', reason: 'homeGovernance.signInPolicy.withdrawal.teamRequires' },
        { code: 'account_would_lose_all_login_routes', reason: 'homeGovernance.signInPolicy.withdrawal.onlyWayIn' },
    ])('says at the row why the Home refused turning a method off, and shows the method on again ($code)', async ({ code, reason }) => {
        const { screen, serverId, revealed } = await renderEditor({
            options: {
                methods: [
                    { id: 'key_challenge', displayName: 'Recovery key', actions: [{ id: 'login', enabled: true, mode: 'keyed' }] },
                    { id: 'mtls', displayName: 'Device certificates (mTLS)', actions: [{ id: 'login', enabled: true, mode: 'either' }] },
                ],
            },
            authentication: { ...NARROWED, enabledMethodIds: ['key_challenge', 'mtls'] },
        });
        harness.answer(serverId, POLICY_PATH, { status: 409, body: { error: code } });

        await screen.pressByTestIdAsync('home-policy-auth-method:mtls');
        expect(screen.findByTestId('home-policy-auth-method:mtls-switch')?.props.value).toBe(false);
        expect(screen.getTextContent()).toContain('homeGovernance.signInPolicy.withdrawal.certificateStops');
        await screen.pressByTestIdAsync('home-policy-auth-save');

        await waitForHomeGovernance(() => expect(harness.requestsFor(POLICY_PATH)).toHaveLength(1));
        await vi.waitFor(() => expect(screen.findByTestId('home-policy-auth-refusal:mtls')).not.toBeNull(), CARD_WAIT);
        const refusal = textUnder(screen.findByTestId('home-policy-auth-refusal:mtls'));
        expect(refusal).toContain('homeGovernance.signInPolicy.withdrawal.staysOn(method=addFlows.signInCertificateTitle)');
        expect(refusal).toContain(reason);
        expect(revealed).toEqual(['home-policy-auth-save.host', 'home-policy-auth-refusal:mtls.host']);
        expect(vi.mocked(Modal.alertAsync)).not.toHaveBeenCalled();
        expect(screen.findByTestId('home-policy-auth-method:mtls-switch')?.props.value).toBe(true);
        expect(screen.findByTestId('home-policy-auth-save')).toBeNull();

        // The next change is a new decision: the refusal goes with it.
        await screen.pressByTestIdAsync('home-policy-auth-admission:closed');
        expect(screen.findByTestId('home-policy-auth-refusal:mtls')).toBeNull();
    });

    it('summarises company sign-in among the methods and leads to where its providers are managed', async () => {
        const { screen, serverId } = await renderEditor();
        const row = screen.findByTestId('home-policy-auth-company-sign-in');
        expect(row).not.toBeNull();
        row?.props.onPress();
        expect(routerPush).toHaveBeenLastCalledWith(
            `/settings/home/${serverId}/sign-in-providers?setting=${encodeURIComponent('homeAdministration.signInProviders.homeConnections')}`,
        );
    });

    it('keeps the deployment wording, with its keys, for a method whose keys only the deployment can set', async () => {
        const { screen } = await renderEditor({
            options: {
                methods: [
                    { id: 'key_challenge', displayName: 'Recovery key', actions: [{ id: 'login', enabled: true, mode: 'keyed' }] },
                    { id: 'github', displayName: 'GitHub', actions: [], unavailable: { requires: ['DATABASE_URL'] } },
                ],
            },
        });

        expect(screen.findByTestId('home-policy-auth-method:github.unavailable-key:0')?.children).toEqual(['DATABASE_URL']);
        expect(screen.findByTestId('home-policy-auth-method:github-switch')?.props.disabled).toBe(true);
        await screen.pressByTestIdAsync('home-policy-auth-method:github');
        expect(routerPush).not.toHaveBeenCalled();
        expect(screen.findByTestId('home-policy-auth-method:github-switch')?.props.value).toBe(false);
    });

    it('shows the pending storage policy selected and says it applies after a restart', async () => {
        const { screen } = await renderEditor({
            options: { storagePolicy: { running: 'required_e2ee', pending: 'optional', fixedBy: null } },
            authentication: { ...NARROWED, storagePolicy: 'optional' },
        });

        expect(renderedTabIsSelected(screen.findByTestId('home-policy-auth-storage:optional'))).toBe(true);
        expect(renderedTabIsSelected(screen.findByTestId('home-policy-auth-storage:required_e2ee'))).toBe(false);
        expect(screen.getTextContent()).toContain(
            'homeGovernance.signInPolicy.storageAppliesAfterRestart(running=homeGovernance.signInPolicy.storageRequired)',
        );
    });

    it('carries the stored anonymous sign-up and storage decisions over when another field is saved', async () => {
        const { screen, serverId, projection } = await renderEditor({
            options: {
                anonymousSignup: { enabled: true, fixedBy: null },
                storagePolicy: { running: 'required_e2ee', pending: 'optional', fixedBy: null },
            },
            authentication: { ...NARROWED, anonymousSignup: true, storagePolicy: 'optional' },
        });
        harness.answer(serverId, POLICY_PATH, { body: HomeGovernancePolicyProjectionV1Schema.parse({ ...projection.policy, revision: 7 }) });

        await screen.pressByTestIdAsync('home-policy-auth-admission:closed');
        await screen.pressByTestIdAsync('home-policy-auth-save');

        await waitForHomeGovernance(() => expect(harness.requestsFor(POLICY_PATH)).toHaveLength(1));
        expect(harness.requestsFor(POLICY_PATH)[0]?.input).toMatchObject({
            authenticationPolicy: { admission: 'closed', anonymousSignup: true, storagePolicy: 'optional' },
        });
    });

    it('locks anonymous sign-up and the storage policy the deployment fixes', async () => {
        const { screen } = await renderEditor({
            options: {
                anonymousSignup: { enabled: false, fixedBy: 'AUTH_ANONYMOUS_SIGNUP_ENABLED' },
                storagePolicy: { running: 'required_e2ee', pending: null, fixedBy: 'HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY' },
            },
        });

        expect(screen.findByTestId('home-policy-auth-anonymous-switch')?.props.disabled).toBe(true);
        expect(screen.findByTestId('home-policy-auth-anonymous.fixed-key:0')?.children).toEqual(['AUTH_ANONYMOUS_SIGNUP_ENABLED']);
        expect(renderedControlIsDisabled(screen.findByTestId('home-policy-auth-storage:optional'))).toBe(true);
        expect(screen.findByTestId('home-policy-auth-storage.fixed-key:0')?.children).toEqual(['HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY']);
        expect(screen.getTextContent()).not.toMatch(/fixedBy(Deployment)?\(/);
    });

    it('never lets the last sign-in method or account type be switched off', async () => {
        const { screen } = await renderEditor();

        expect(screen.findByTestId('home-policy-auth-method:key_challenge-switch')?.props.disabled).toBe(true);
        // Account types are one choice among the three allowed sets; "none" is not one of them.
        expect(['e2ee', 'both', 'plain'].map((id) => screen.findByTestId(`home-policy-auth-modes:${id}`) !== null)).toEqual([true, true, true]);
        expect(screen.findByTestId('home-policy-auth-mode:e2ee-switch')).toBeNull();
    });

    it('offers the recommended account type only while people can choose between both', async () => {
        const { screen } = await renderEditor();

        // E2EE-only leaves nothing to recommend; the row would have no effect.
        expect(screen.findByTestId('home-policy-auth-recommended')).toBeNull();
        await screen.pressByTestIdAsync('home-policy-auth-modes:both');
        expect(screen.findByTestId('home-policy-auth-recommended:e2ee')).not.toBeNull();
        expect(screen.findByTestId('home-policy-auth-recommended:plain')).not.toBeNull();
    });

    it('shows the one account type that applies until the owner chooses, not every type they could choose', async () => {
        const { screen } = await renderEditor({
            options: { permittedAccountModes: ['plain', 'e2ee'], recommendedProvisioningMode: 'e2ee' },
            authentication: { status: 'inherited' },
        });
        expect(screen.getTextContent()).toContain('homeGovernance.signInPolicy.accountTypesE2eeDescription');
        expect(screen.findByTestId('home-policy-auth-recommended')).toBeNull();
    });

    it('keeps a stored method the deployment no longer lists visible until it is removed, and requires a valid recommendation', async () => {
        const { screen, serverId, projection } = await renderEditor({
            authentication: {
                ...NARROWED,
                enabledMethodIds: ['retired_method'],
                permittedAccountModes: ['plain'],
                recommendedProvisioningMode: 'plain',
            },
        });
        harness.answer(serverId, POLICY_PATH, { body: HomeGovernancePolicyProjectionV1Schema.parse({ ...projection.policy, revision: 7 }) });

        expect(screen.findByTestId('home-policy-auth-method:retired_method-switch')?.props.value).toBe(true);
        await screen.pressByTestIdAsync('home-policy-auth-method:key_challenge');
        await screen.pressByTestIdAsync('home-policy-auth-method:retired_method');
        await screen.pressByTestIdAsync('home-policy-auth-modes:e2ee');
        // An authored recommendation is not silently removed by an account-type edit.
        expect(renderedControlIsDisabled(screen.findByTestId('home-policy-auth-save'))).toBe(true);
        await screen.pressByTestIdAsync('home-policy-auth-recommended:e2ee');
        await screen.pressByTestIdAsync('home-policy-auth-save');

        await waitForHomeGovernance(() => expect(harness.requestsFor(POLICY_PATH)).toHaveLength(1));
        expect(harness.requestsFor(POLICY_PATH)[0]?.input).toMatchObject({
            authenticationPolicy: {
                enabledMethodIds: ['key_challenge'],
                permittedAccountModes: ['e2ee'],
                recommendedProvisioningMode: 'e2ee',
            },
        });
    });

    it('explains when the Home rejects a policy and preserves the choice for correction', async () => {
        const { screen, serverId } = await renderEditor();
        harness.answer(serverId, POLICY_PATH, { status: 400, body: { error: 'home_policy_invalid' } });

        await screen.pressByTestIdAsync('home-policy-auth-admission:closed');
        await screen.pressByTestIdAsync('home-policy-auth-save');

        await waitForHomeGovernance(() => expect(Modal.alertAsync).toHaveBeenCalledWith(
            'homeGovernance.changeFailedTitle', 'homeGovernance.invalidPolicy',
        ));
        expect(renderedTabIsSelected(screen.findByTestId('home-policy-auth-admission:closed'))).toBe(true);
        expect(harness.requestsFor(POLICY_PATH)).toHaveLength(1);
    });

    it('keeps the draft through a stale revision and asks for a reload', async () => {
        const refresh = vi.fn();
        const { screen, serverId } = await renderEditor({ refresh });
        harness.answer(serverId, POLICY_PATH, { status: 409, body: { error: 'home_policy_revision_conflict' } });

        await screen.pressByTestIdAsync('home-policy-auth-admission:closed');
        await screen.pressByTestIdAsync('home-policy-auth-save');

        await waitForHomeGovernance(() => expect(refresh).toHaveBeenCalled());
        expect(renderedTabIsSelected(screen.findByTestId('home-policy-auth-admission:closed'))).toBe(true);
        expect(renderedControlIsDisabled(screen.findByTestId('home-policy-auth-save'))).toBe(false);
    });

    it('writes an inherited document without authoring deployment values', async () => {
        const { screen, serverId, projection } = await renderEditor({
            authentication: { status: 'inherited' },
            options: { signInService: { deploymentMode: 'disabled', canDisable: false } },
        });
        harness.answer(serverId, POLICY_PATH, { body: HomeGovernancePolicyProjectionV1Schema.parse({ ...projection.policy, revision: 7 }) });
        const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
        const admission = screen.root.findAllByType(DropdownMenu).find((node) => node.props.testID === 'home-policy-auth-admission');
        expect(admission?.props.selectedId).toBe('inherited');
        expect(admission?.props.items.map((item: { id: string }) => item.id)).toEqual(['inherited', 'self_service', 'invitation_only', 'closed']);
        // Drive the shared select's public value callback; its portal/measurement is covered by the control's own suite.
        await act(async () => admission?.props.onSelect('closed'));
        await screen.pressByTestIdAsync('home-policy-auth-save');

        await waitForHomeGovernance(() => expect(harness.requestsFor(POLICY_PATH)).toHaveLength(1));
        expect(harness.requestsFor(POLICY_PATH)[0]?.input).toEqual({
            expectedRevision: 6,
            authenticationPolicy: { v: 1, admission: 'closed', signInService: null },
        });
    });
});
