import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import { randomUUID } from 'node:crypto';
import fastifyRateLimit from '@fastify/rate-limit';
import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { acceptHostedVoiceProcessing } from '@happier-dev/protocol/voice/settings/providerSelection';
import { HAPPIER_CLOUD_PLANS_CATALOG_V1 } from '@happier-dev/protocol/plans/happierCloudPlansCatalog';
import { hostedVoiceBalanceSchema } from '@happier-dev/protocol/voice/hostedVoice';
import { HAPPIER_HOSTED_VOICE_PROVIDER_ID } from '@happier-dev/protocol/voice/settings/providerSettings';
import { createAuthenticatedTestApp } from '../../../../server/sources/app/api/testkit/sqliteFastify';
import { voiceRoutes } from '../../../../server/sources/app/api/routes/voice/voiceRoutes';
import { recordVoicePackDebitInTx, reconcileVoicePackOrdersInTx } from '../../../../server/sources/app/voice/voicePackLedger';
import { db } from '../../../../server/sources/storage/db';
import { inTx } from '../../../../server/sources/storage/inTx';
import { createLightSqliteHarness } from '../../../../server/sources/testkit/lightSqliteHarness';

import { waitForTestEvent } from '@/dev/testkit/hooks/waitForTestEvent';
import { createOpenAiVoiceRuntimeEnvironment } from '@/dev/testkit/harness/openAiVoiceRuntime';
import { installVoiceWebRtcBrowserBoundary } from '@/dev/testkit/harness/voiceWebRtcHarness';

vi.mock('socket.io-client', async (original) =>
    (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(original));
vi.mock('expo-audio', async () => (await import('@/dev/testkit/mocks/expoAudio')).expoAudioModuleMock());
vi.mock('expo-router', async () =>
    (await import('@/dev/testkit/mocks/router')).createExpoRouterMock({ pathname: '/', params: {}, segments: [] }).module);
vi.mock('react-native', async () =>
    (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock({ Platform: { OS: 'web' } }));

type VoiceEnvironment = Awaited<ReturnType<typeof createOpenAiVoiceRuntimeEnvironment>>;
let database: Awaited<ReturnType<typeof createLightSqliteHarness>> | undefined;
let browser: ReturnType<typeof installVoiceWebRtcBrowserBoundary> | undefined;
let environment: VoiceEnvironment | undefined;
let screen: Awaited<ReturnType<typeof import('@/dev/testkit/render/renderScreen').renderScreen>> | undefined;
let disposeActionLoader: (() => void) | undefined;
let lifecycleStore: typeof import('@/voice/session/voiceSessionLifecycleControllerStore') | undefined;
let readSnapshot: typeof import('@/voice/session/voiceSessionStore').getVoiceSessionSnapshot;
let subscribeToSnapshot: typeof import('@/voice/session/voiceSessionStore').subscribeToVoiceSessionSnapshot;
let translate: typeof import('@/text').t;
let originalPermissions: PropertyDescriptor | undefined;
let permissionsReplaced = false;
const app = createAuthenticatedTestApp();
const admissions: number[] = [];
const initialBalanceResponse = createDeferred<Readonly<{ status: number; body: string }>>();
let accountId: string;
const observed: { dock?: ReturnType<typeof import('@/components/voice/surface/useVoiceSurfaceModel').useVoiceSurfaceModel> } = {};
const start = 'voice-setup.step.first_turn.phrase';
const cloudPack = HAPPIER_CLOUD_PLANS_CATALOG_V1.addOns.voicePack;

async function requestVoice(path: string) {
    if (path === '/v1/features' || path === '/v1/features/authenticated') {
        return Response.json({ features: { voice: { enabled: true, happierVoice: { enabled: true } },
            plans: { enabled: true, paid: { enabled: true } } }, capabilities: { voice: { configured: true } } });
    }
    if (path !== '/v1/voice/balance' && path !== '/v1/voice/token') return;
    const mint = path === '/v1/voice/token';
    const response = await app.inject({
        method: mint ? 'POST' : 'GET', url: path,
        headers: { 'x-test-user-id': accountId }, ...(mint ? { payload: {} } : {}),
    });
    if (mint) admissions.push(response.statusCode);
    else initialBalanceResponse.resolve({ status: response.statusCode, body: response.body });
    return new Response(response.body, { status: response.statusCode, headers: { 'content-type': 'application/json' } });
}

beforeAll(async () => {
    database = await createLightSqliteHarness({
        tempDirPrefix: 'voice-spent-pack-app-',
        observeSetup: phase => console.info(`[voice spent Pack fixture] ${phase}`),
        env: {
            HAPPIER_PLANS__CONFIG: 'cloud',
            HAPPIER_FEATURE_VOICE__ENABLED: 'true',
            VOICE_BRIDGE_WS_URL: 'ws://localhost/v1/realtime',
            VOICE_BRIDGE_SIGNING_SECRET: 'test-signing',
            VOICE_BRIDGE_INTERNAL_SECRET: 'test-internal',
            VOICE_GLOBAL_PROVIDER_USD_PER_DAY_MAX: '10',
            VOICE_PROVIDER_USD_PER_MINUTE: '0.1',
            POLAR_ACCESS_TOKEN: 'fixture',
            POLAR_WEBHOOK_SECRET: 'fixture',
            HAPPIER_VOICE_PACKS__CONFIG: JSON.stringify({ v: 1, packs: [
                { ...cloudPack, polarProductId: randomUUID() },
            ] }),
        },
    });
    app.register(fastifyRateLimit, { global: false });
    voiceRoutes(app, () => true);
    await app.ready();
});

// The global per-test reset clears the restored Home and browser globals.
beforeEach(async () => {
    browser = installVoiceWebRtcBrowserBoundary();
    originalPermissions = Object.getOwnPropertyDescriptor(navigator, 'permissions');
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: {
        query: async () => ({ state: 'granted' }),
    } });
    permissionsReplaced = true;
    environment = await createOpenAiVoiceRuntimeEnvironment({ voiceRequest: requestVoice });
    accountId = environment.accountProfile.id;
    await db.account.create({ data: { id: accountId, encryptionMode: 'plain' } });
    await inTx(async tx => {
        const grantSeconds = cloudPack.minutes * 60;
        await reconcileVoicePackOrdersInTx(tx, accountId, [{ id: randomUUID(), grantSeconds, refund: null }]);
        await recordVoicePackDebitInTx(tx, accountId, randomUUID(), grantSeconds, new Date());
    });
});

beforeEach(async () => {
    const account = environment;
    if (!account) throw new Error('The spent Pack Account was not prepared');
    const [
        { renderScreen },
        { installRealActionExecutorModuleLoader },
        { InjectedAuthProvider },
        mountedLifecycleStore,
        { getVoiceSessionSnapshot, subscribeToVoiceSessionSnapshot },
        { VoiceSessionRuntime },
        { VoiceGlance },
        { useVoiceSurfaceModel },
        { useVoiceSetupBlock },
        { VoiceStatusCard },
        { voiceSettingsParse },
        { t },
    ] = await Promise.all([
        import('@/dev/testkit/render/renderScreen'),
        import('@/dev/testkit/harness/actionHomesHttpHarness'),
        import('@/auth/context/AuthContext'),
        import('@/voice/session/voiceSessionLifecycleControllerStore'),
        import('@/voice/session/voiceSessionStore'),
        import('@/voice/session/VoiceSessionRuntime'),
        import('@/components/voice/presence/VoiceGlance'),
        import('@/components/voice/surface/useVoiceSurfaceModel'),
        import('@/voice/settings/setup/VoiceSetupItem'),
        import('@/voice/settings/status/VoiceStatusCard'),
        import('@/sync/domains/settings/voiceSettings'),
        import('@/text'),
    ]);
    disposeActionLoader = await installRealActionExecutorModuleLoader();
    lifecycleStore = mountedLifecycleStore;
    readSnapshot = getVoiceSessionSnapshot;
    subscribeToSnapshot = subscribeToVoiceSessionSnapshot;
    translate = t;
    const hosted = { ...acceptHostedVoiceProcessing(voiceSettingsParse(account.persistedAccountSettings.voiceSettingsV1)),
        providerId: HAPPIER_HOSTED_VOICE_PROVIDER_ID };
    const { storage } = await import('@/sync/domains/state/storage');
    const { resetServerFeaturesClientForTests } = await import('@/sync/api/capabilities/serverFeaturesClient');
    storage.getState().deleteSession(account.historySessionId);
    account.sessionHttp.replaceSession(account.historySessionId);
    resetServerFeaturesClientForTests();
    await account.configureVoice(hosted);
    function Scene() {
        const setup = useVoiceSetupBlock({ layout: 'wide' });
        const dock = useVoiceSurfaceModel({ variant: 'sidebar', sessionId: null });
        observed.dock = dock;
        return <>
            <VoiceSessionRuntime />
            {setup?.renderPanel?.({ close() {} })}
            {dock ? <VoiceGlance model={dock} presentation="companion" /> : null}
            <VoiceStatusCard voice={hosted} />
        </>;
    }
    const mounted = await renderScreen(<InjectedAuthProvider credentials={account.accountConnection.credentials}><Scene /></InjectedAuthProvider>);
    screen = mounted;
    await vi.waitFor(() => expect(mounted.findByTestId(start)).not.toBeNull());
});

it('uses a real spent Pack refusal for first-use Setup, the dock, and Settings', async () => {
    const mounted = screen;
    if (!mounted || !browser) throw new Error('The spent Pack Voice surfaces were not mounted');
    const declined = waitForTestEvent(subscribeToSnapshot, readSnapshot, snapshot => Boolean(snapshot.errorCode));
    mounted.pressByTestId(start);
    console.info('[voice spent Pack fixture] mounted_try_dispatched');
    expect(await declined).toMatchObject({ errorCode: 'voice_balance_depleted' });
    console.info('[voice spent Pack fixture] typed_refusal_projected');
    expect(admissions).toEqual([403]);
    expect(browser.captures).toHaveLength(0);
    await act(async () => {
        const balance = await initialBalanceResponse.promise;
        expect(balance.status).toBe(200);
        expect(hostedVoiceBalanceSchema.parse(JSON.parse(balance.body))).toMatchObject({
            status: 'depleted', remainingSeconds: 0, canPurchaseTopUp: true,
        });
    });
    console.info('[voice spent Pack fixture] signed_balance_settled');
    expect(mounted.findByTestId('voice-setup-quota-switch-own-stack')).not.toBeNull();
    expect(mounted.findByTestId('voice-setup-quota-add-minutes')).not.toBeNull();
    expect(mounted.findByTestId('voice-glance-switch-own-stack')).not.toBeNull();
    expect(mounted.findByTestId('voice-glance-add-minutes')).not.toBeNull();
    expect(observed.dock?.attemptControl.onResumeAfterTopUp).toBeUndefined();
    expect(mounted.getTextContent()).not.toContain(translate('settingsVoice.pages.minutes.usedUpBodyShort'));
    expect(mounted.getTextContent()).not.toContain(translate('settingsVoice.pages.minutes.stoppedAtZero'));
    expect(mounted.getTextContent()).not.toContain(translate('settingsVoice.pages.minutes.noMinutesYourPlan'));
});

afterEach(async () => {
    const lifecycle = lifecycleStore?.getVoiceSessionLifecycleController();
    try {
        await screen?.unmount();
        await lifecycle?.dispose();
        lifecycleStore?.setVoiceSessionLifecycleController(null);
        await environment?.dispose();
    } finally {
        disposeActionLoader?.();
        browser?.restore();
        if (permissionsReplaced) {
            if (originalPermissions) Object.defineProperty(navigator, 'permissions', originalPermissions);
            else Reflect.deleteProperty(navigator, 'permissions');
        }
    }
});

afterAll(async () => {
    try {
        await app.close();
    } finally {
        await database?.close();
    }
});
