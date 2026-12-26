import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { formatRecoveryKey, parseRecoveryKey } from '@happier-dev/protocol';
import { SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import tweetnacl from 'tweetnacl';

import { projectCliActionFailure } from '../../../../../apps/cli/src/cli/commands/session/shared/projectCliActionFailure.ts';
import * as liveUsage from './usageLiveAccount.mjs';

const { withLiveUsageAccount } = liveUsage;

function fixtureHomeChallenge(home) {
    return Response.json({
        challengeId: 'fixture-challenge',
        nonce: 'fixture-nonce',
        issuedAt: '2026-12-22T00:00:00.000Z',
        expiresAt: '2026-12-22T00:01:00.000Z',
        audience: { origin: home.origin },
    });
}

if (process.env.USAGE_FIXTURE_TEST_LEGACY_AUTH === '1') {
    test('a worker with the older testkit refuses before creating an Account', async t => {
        const scratch = await mkdtemp(join(tmpdir(), 'usage-account-legacy-test-'));
        t.after(() => rm(scratch, { recursive: true, force: true }));
        const previous = process.env.TMPDIR;
        process.env.TMPDIR = scratch;
        t.after(() => {
            if (previous === undefined) delete process.env.TMPDIR;
            else process.env.TMPDIR = previous;
        });
        const home = new URL('http://usage-account.fixture.invalid');
        let provisionRequests = 0;
        t.mock.method(globalThis, 'fetch', async input => {
            switch (new URL(input).pathname) {
                case '/v1/features':
                    return Response.json({ features: {}, capabilities: { serverIdentity: { serverIdentityId: 'srv_usageFixture' } } });
                case '/v1/auth':
                    provisionRequests += 1;
                    return Response.json({}, { status: 503 });
                default:
                    throw new Error('Unexpected fixture request');
            }
        });

        const outcome = await withLiveUsageAccount({ app: home, home, label: 'usage-account-legacy', emit() {} }, () => {
            assert.fail('an older testkit must not run the journey');
        }).then(() => null, error => error);
        assert.equal(provisionRequests, 0, 'older testkit issued Account provisioning without durable recovery custody');
        assert.equal(outcome?.code, 'fixture_provisioning_unsupported');
    });
} else {
    test('reports only the signed CLI refusal code and Account match', () => {
        const accountId = '51082e14-8eba-445f-9f7c-c8d483825ff9';
        const otherAccountId = '58bb75c1-df3f-4d80-b75d-4c8fee7e4f07';
        const kind = 'auth_recovery_key_login';
        const outcomes = [];
        const emit = (step, facts) => outcomes.push({ step, ...facts });
        liveUsage.assertLiveUsageCliSignIn({ ok: true, kind, data: { accountId } }, accountId, emit);

        assert.throws(() => liveUsage.assertLiveUsageCliSignIn({
            ok: false, kind,
            error: { code: 'home-identity-mismatch', message: 'private-response-content' },
        }, accountId, emit), { code: 'home-identity-mismatch' });
        assert.throws(() => liveUsage.assertLiveUsageCliSignIn({
            ok: true, kind, data: { ok: false, reason: 'requires_enrolled_account' },
        }, accountId, emit), { code: 'requires_enrolled_account' });
        assert.throws(() => liveUsage.assertLiveUsageCliSignIn({
            ok: true, kind, data: { accountId: otherAccountId, machineId: 'private-machine-identity' },
        }, accountId, emit), { code: 'fixture_cli_sign_in_failed' });
        assert.throws(() => liveUsage.assertLiveUsageCliSignIn({
            ok: false, kind, error: { code: otherAccountId }, data: { accountId },
        }, accountId, emit), { code: 'fixture_cli_sign_in_failed' });
        assert.deepEqual(outcomes, [
            { step: 'fixture_cli_sign_in_failed', code: 'home-identity-mismatch', accountMatched: false },
            { step: 'fixture_cli_sign_in_failed', code: 'requires_enrolled_account', accountMatched: false },
            { step: 'fixture_cli_sign_in_failed', code: 'fixture_cli_sign_in_failed', accountMatched: false },
            { step: 'fixture_cli_sign_in_failed', code: 'fixture_cli_sign_in_failed', accountMatched: true },
        ]);
    });

    test('reports the signed Session launch cause without emitting the result', () => {
        const outcomes = [];
        const emit = (step, facts) => outcomes.push({ step, ...facts });
        const success = { type: 'success' };
        assert.equal(liveUsage.unwrapLiveUsageSignedAction({ ok: true, data: { result: {
            ok: true, data: success,
        } } }, SESSION_SPAWN_NEW_ACTION_ID_V1, emit), success);
        assert.throws(() => liveUsage.unwrapLiveUsageSignedAction({ ok: true, data: { result: {
            ok: false, errorCode: 'spawn_failed', error: 'private launch output', details: { body: 'private details' },
            failureCause: { phase: 'session_spawn.scope_readiness', errorClass: 'Error',
                errorCode: 'session_scope_exit_helper_unavailable', httpStatus: null, requestId: 'private request identity' },
        } } }, SESSION_SPAWN_NEW_ACTION_ID_V1, emit), { message: 'signed_action_refused' });
        assert.deepEqual(outcomes, [{ step: 'signed_action_refused', id: SESSION_SPAWN_NEW_ACTION_ID_V1, code: 'spawn_failed',
            phase: 'session_spawn.scope_readiness', causeCode: 'session_scope_exit_helper_unavailable', httpStatus: null }]);
    });

    test('reports the signed Action refusal from the CLI error envelope', () => {
        const outcomes = [];
        assert.throws(() => liveUsage.unwrapLiveUsageSignedAction({
            v: 1, ok: false, kind: 'actions_invoke', error: projectCliActionFailure({
                errorCode: 'spawn_failed', errorMessage: 'private launch output',
                failureCause: { phase: 'session.launch.client_start', errorClass: 'Error',
                    errorCode: 'metadata_privacy_upgrade_required', httpStatus: 409 },
            }, 'c33221ae-cc0a-4a55-aa3a-68cb75de4e51'),
        }, SESSION_SPAWN_NEW_ACTION_ID_V1, (step, facts) => outcomes.push({ step, ...facts })),
        { message: 'signed_action_refused' });
        assert.deepEqual(outcomes, [{ step: 'signed_action_refused', id: SESSION_SPAWN_NEW_ACTION_ID_V1, code: 'spawn_failed',
            phase: 'session.launch.client_start', causeCode: 'metadata_privacy_upgrade_required', httpStatus: 409 }]);
    });

    for (const { name, hasRequest, available, sameAccount } of [
        { name: 'reopens the same Account after present-user refusal', hasRequest: true, available: true, sameAccount: true },
        { name: 'retires an already held Account from its record', hasRequest: false, available: true, sameAccount: true },
        { name: 'leaves erasure pending when proof opens a different Account', hasRequest: true, available: true, sameAccount: false },
        { name: 'leaves erasure pending when the local record is unavailable', hasRequest: true, available: false, sameAccount: true },
    ]) test(name, async t => {
        const directory = await mkdtemp(join(tmpdir(), 'usage-account-present-user-test-'));
        t.after(() => rm(directory, { recursive: true, force: true }));
        const home = new URL('https://usage-account.fixture.invalid');
        const accountId = 'owned-fixture';
        const locator = join(directory, 'recovery.json');
        const recoveryKey = formatRecoveryKey(new Uint8Array(32));
        if (available) {
            await writeFile(locator, JSON.stringify({ home: home.origin, accountId, recoveryKey }), { mode: 0o600 });
        }
        const calls = [];
        let erased = false;
        t.mock.method(globalThis, 'fetch', async (input, init) => {
            const path = new URL(input).pathname;
            calls.push(path);
            if (path === '/v1/auth/challenge') {
                return fixtureHomeChallenge(home);
            }
            if (path === '/v1/auth') {
                const proof = JSON.parse(init.body);
                assert.equal(proof.proofSuite, 'ml-dsa-65');
                assert.equal(proof.challengeId, 'fixture-challenge');
                assert.equal(proof.requireExistingAccount, true);
                assert.ok(typeof proof.signature === 'string' && proof.signature.length > 0);
                return Response.json({ token: 'fixture-present-user' });
            }
            const present = new Headers(init.headers).get('authorization') === 'Bearer fixture-present-user';
            if (path === '/v1/account/profile') {
                if (erased) return Response.json({}, { status: 401 });
                return Response.json({ id: present && !sameAccount ? 'different-fixture' : accountId });
            }
            assert.equal(path, '/v1/auth/account/delete');
            if (!present) return Response.json({ error: 'present_user_required' }, { status: 403 });
            assert.ok(sameAccount, 'crossed proof must not reach erasure');
            erased = true;
            return Response.json({ status: 'deleted', unconfirmedExternalSteps: [] });
        });
        const request = hasRequest ? (path, method, body) => fetch(new URL(path, home), { method, body: JSON.stringify(body) }) : undefined;
        const outcome = await liveUsage.retireLiveUsageAccount({ home, accountId, locator, request });
        assert.deepEqual(outcome, available && sameAccount
            ? { status: 'deleted', httpStatus: 200 }
            : { status: 'pending', code: 'present_user_required', httpStatus: 403, locator });
        assert.deepEqual(calls, [
            ...(hasRequest ? ['/v1/account/profile', '/v1/auth/account/delete'] : []),
            ...(available ? ['/v1/auth/challenge', '/v1/auth', '/v1/account/profile'] : []),
            ...(available && sameAccount ? ['/v1/auth/account/delete', '/v1/account/profile'] : []),
        ]);
        if (available && !sameAccount) assert.ok(await stat(locator));
    });

    test('an Account-only fixture retains recovery custody when the provisioning reply is lost', async t => {
        const fixtureRoot = await mkdtemp(join(tmpdir(), 'usage-account-only-test-'));
        t.after(() => rm(fixtureRoot, { recursive: true, force: true }));
        for (const key of ['HAPPIER_STACK_HOME_DIR', 'TMPDIR']) {
            const previous = process.env[key];
            process.env[key] = fixtureRoot;
            t.after(() => {
                if (previous === undefined) delete process.env[key];
                else process.env[key] = previous;
            });
        }
        const home = new URL('http://usage-account.fixture.invalid');
        const replyLost = new Error('provisioning reply lost at the transport');
        const events = [];
        let locator;
        const requests = [];
        t.mock.method(globalThis, 'fetch', async input => {
            const path = new URL(input).pathname;
            requests.push(path);
            if (path === '/v1/features') {
                return Response.json({ features: {}, capabilities: { serverIdentity: { serverIdentityId: 'srv_usageFixture' } } });
            }
            if (path === '/v1/auth/challenge') return fixtureHomeChallenge(home);
            assert.equal(path, '/v1/auth');
            assert.ok(locator, 'the recovery locator must exist before provisioning');
            assert.ok(await stat(locator));
            throw replyLost;
        });

        assert.equal(typeof liveUsage.withLiveUsageAccountLifetime, 'function', 'give signed HTTP fixtures their own entry');
        await assert.rejects(liveUsage.withLiveUsageAccountLifetime({
            home,
            label: 'usage-account-only',
            emit(step, facts) {
                if (step === 'fixture_recovery_locator') locator = facts.path;
                events.push(step);
            },
        }, () => assert.fail('an unconfirmed Account must not reach the caller')), error => error === replyLost);
        assert.deepEqual(requests, ['/v1/features', '/v1/auth/challenge', '/v1/auth']);
        assert.deepEqual(events, ['fixture_recovery_locator']);
        assert.ok(await stat(locator), 'the Account may have been created even when its reply was lost');
    });

    for (const { status, body, diagnostic, formerProfileStatus = 401 } of [
        { status: 503, body: { error: 'database_transaction_timeout', statusCode: 503 },
            diagnostic: { code: 'database_transaction_timeout' } },
        { status: 200, body: { status: 'disabled_pending_completion' },
            diagnostic: { status: 'disabled_pending_completion' } },
        { status: 200, body: { status: 'deleted', unconfirmedExternalSteps: [] } },
        { status: 200, body: { status: 'deleted', unconfirmedExternalSteps: [] }, formerProfileStatus: 503,
            diagnostic: { stage: 'verification', httpStatus: 503, status: 'deleted' } },
    ]) test(`persists custody before enrollment and reports ${diagnostic?.stage ?? body.error ?? body.status} beside the setup failure`, async t => {
        const fixtureRoot = await mkdtemp(join(tmpdir(), 'usage-account-evidence-test-'));
        t.after(() => rm(fixtureRoot, { recursive: true, force: true }));
        for (const key of ['HAPPIER_STACK_HOME_DIR', 'TMPDIR']) {
            const previous = process.env[key];
            process.env[key] = fixtureRoot;
            t.after(() => {
                if (previous === undefined) delete process.env[key];
                else process.env[key] = previous;
            });
        }
        const accountId = '51082e14-8eba-445f-9f7c-c8d483825ff9';
        const setupFailure = new Error('test enrollment transport failed');
        const home = new URL('http://usage-account.fixture.invalid');
        const events = [];
        const locator = () => events.find(event => event.step === 'fixture_recovery_locator')?.path;
        let erased = false;
        let recoveryKey;
        const expectedStatus = body.status;
        t.mock.method(globalThis, 'fetch', async (input, init) => {
            switch (new URL(input).pathname) {
                case '/v1/features':
                    return Response.json({ features: {}, capabilities: { serverIdentity: { serverIdentityId: 'srv_usageFixture' } } });
                case '/v1/auth': {
                    assert.ok(locator(), 'emit the private locator before sending the provisioning request');
                    const stored = JSON.parse(await readFile(locator(), 'utf8'));
                    recoveryKey = stored.recoveryKey;
                    assert.equal(stored.home, home.origin);
                    if (process.platform !== 'win32') assert.equal((await stat(locator())).mode & 0o777, 0o600);
                    const seed = parseRecoveryKey(recoveryKey);
                    assert.ok(seed.ok, 'private locator contains a usable recovery key');
                    const keyPair = tweetnacl.sign.keyPair.fromSeed(seed.bytes);
                    try {
                        assert.ok(Buffer.from(keyPair.publicKey).toString('base64') === JSON.parse(init.body).publicKey,
                            'the retained recovery key must name the Account being created');
                    } finally {
                        keyPair.secretKey.fill(0);
                        seed.bytes.fill(0);
                    }
                    const subject = Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url');
                    return Response.json({ token: `test.${subject}.signature` });
                }
                case '/v1/account/profile':
                    return erased ? Response.json({}, { status: formerProfileStatus }) : Response.json({ id: accountId });
                case '/v1/auth/challenge': {
                    if (!recoveryKey) return fixtureHomeChallenge(home);
                    const stored = JSON.parse(await readFile(locator(), 'utf8'));
                    assert.equal(stored.accountId, accountId, 'persist Account identity before the first enrollment request');
                    assert.ok(stored.recoveryKey === recoveryKey, 'preserve the creation recovery key');
                    throw setupFailure;
                }
                case '/v1/auth/account/delete':
                    erased = expectedStatus === 'deleted';
                    return Response.json(body, { status });
                default:
                    throw new Error('Unexpected fixture request');
            }
        });

        const emit = (step, facts) => events.push({ step, ...facts });
        await assert.rejects(withLiveUsageAccount({ app: home, home, label: 'usage-account-evidence', emit }, () => {
            assert.fail('failed enrollment must stop the journey');
        }), error => error === setupFailure);
        const publicOutput = JSON.stringify(events);
        assert.ok(!publicOutput.includes(recoveryKey), 'never report recovery material');
        assert.ok(!publicOutput.includes(accountId), 'report a locator instead of the Account ID');
        const retirement = events.filter(event => event.step.startsWith('fixture_retire') || event.step === 'fixture_account_erasure_result');
        if (diagnostic) {
            assert.deepEqual(retirement, [{ step: 'fixture_retirement_failed', owner: 'account', stage: 'erasure', httpStatus: status, locator: locator(), ...diagnostic }]);
            assert.ok(await stat(locator()), 'retain the private locator after a failed erasure');
        } else {
            assert.deepEqual(retirement, [{ step: 'fixture_account_erasure_result', status: 'deleted', httpStatus: 200 },
                { step: 'fixture_retired' }]);
            await assert.rejects(stat(locator()), { code: 'ENOENT' });
        }
    });
}
