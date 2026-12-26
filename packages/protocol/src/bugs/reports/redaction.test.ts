import { describe, expect, it } from 'vitest';
import { formatSharedSavedSecretRefV1 } from '../../account/settings/savedSecretReferenceV1';

import {
  createSensitiveDiagnosticTextRedactor,
  redactBugReportSensitiveText,
  registerSensitiveDiagnosticValues,
} from './redaction.js';

it('keeps a provider failure reason while redacting bare bearer credentials', () => {
  expect(redactBugReportSensitiveText('MCP startup failed: Bearer private-token_123+/=; executable missing'))
    .toBe('MCP startup failed: Bearer [REDACTED]; executable missing');
});

it('keeps the text around a quoted bearer value and after a quote that only closes the text', () => {
  expect(redactBugReportSensitiveText('Provider rejected bearer "opaque-credential"; retry with "plan b"'))
    .toBe('Provider rejected Bearer "[REDACTED]"; retry with "plan b"');
  const closed = JSON.stringify({ message: 'the scheme is Bearer ', next: 'still readable' });
  expect(redactBugReportSensitiveText(closed)).toBe(closed);
});

it('redacts issued public-link fragments in diagnostic text and serialized Action results', () => {
  for (const input of [
    'issued https://public.example/s/lookup#k=FRAGMENT_SENTINEL',
    JSON.stringify({ result: { url: 'https://public.example/s/lookup?ref=agent#k=FRAGMENT_SENTINEL' } }),
  ]) {
    expect(redactBugReportSensitiveText(input)).not.toContain('FRAGMENT_SENTINEL');
    expect(redactBugReportSensitiveText(input)).not.toContain('/s/lookup');
  }
});

it('redacts private HTML fragment content in diagnostic text and serialized Action results', () => {
  for (const input of ['preview https://isolated.example/a/document#d=PRIVATE_HTML_SENTINEL', JSON.stringify({ previewUrl: 'https://isolated.example/a/document?ref=agent#d=PRIVATE_HTML_SENTINEL' })]) {
    expect(redactBugReportSensitiveText(input)).not.toContain('PRIVATE_HTML_SENTINEL');
  }
});

describe('runtime diagnostic sensitive-value leases', () => {
  it('redacts exact non-token-shaped values only while a lease is active', () => {
    const value = 'provider-key-with-spaces and punctuation !';
    const lease = registerSensitiveDiagnosticValues([value]);
    try {
      expect(redactBugReportSensitiveText(`failed with ${value}`)).toBe('failed with [REDACTED]');
    } finally {
      lease.close();
    }
    expect(redactBugReportSensitiveText(`failed with ${value}`)).toBe(`failed with ${value}`);
  });

  it('reference-counts overlapping leases and makes close idempotent', () => {
    const value = 'same non-token-shaped provider credential';
    const first = registerSensitiveDiagnosticValues([value]);
    const second = registerSensitiveDiagnosticValues([value]);
    try {
      first.close();
      first.close();
      expect(redactBugReportSensitiveText(value)).toBe('[REDACTED]');
    } finally {
      first.close();
      second.close();
    }
    expect(redactBugReportSensitiveText(value)).toBe(value);
  });

  it('rejects empty values instead of turning every diagnostic into redacted text', () => {
    expect(() => registerSensitiveDiagnosticValues([''])).toThrow(/empty/u);
  });

  it('redacts JSON-escaped and URL-encoded representations of an exact value', () => {
    const value = 'provider "credential"\nwith spaces';
    const lease = registerSensitiveDiagnosticValues([value]);
    try {
      const jsonEscaped = JSON.stringify(value).slice(1, -1);
      expect(redactBugReportSensitiveText(`stderr=${jsonEscaped}`)).toBe('stderr=[REDACTED]');
      expect(redactBugReportSensitiveText(`query=${encodeURIComponent(value)}`)).toBe('query=[REDACTED]');
    } finally {
      lease.close();
    }
  });

  it('shares only an opaque controller across bundled module copies, never the raw value map', () => {
    const value = 'opaque registry provider credential';
    const lease = registerSensitiveDiagnosticValues([value]);
    try {
      const controller = Reflect.get(
        globalThis,
        Symbol.for('happier.protocol.sensitiveDiagnosticValues.v2'),
      ) as unknown;
      expect(controller).not.toBeInstanceOf(Map);
      expect(JSON.stringify(controller)).not.toContain(value);
    } finally {
      lease.close();
    }
  });

  it('supports isolated exact-value leases without changing process-global support redaction', () => {
    const value = 'q';
    const isolated = createSensitiveDiagnosticTextRedactor();
    const lease = isolated.register([value]);
    try {
      expect(isolated.redact(`value=${value}`)).toBe('value=[REDACTED]');
      expect(redactBugReportSensitiveText(`ordinary ${value} value`)).toBe(`ordinary ${value} value`);
    } finally {
      lease.close();
    }
    expect(isolated.redact(`value=${value}`)).toBe(`value=${value}`);
  });
});

describe('constructible credential shapes in diagnostic text', () => {
  it('redacts an unlabelled Happier refresh credential in diagnostic text', () => {
    const credential = `hpr1.sign-in-a.${'A'.repeat(43)}`;
    expect(redactBugReportSensitiveText(`refresh failed for ${credential}`))
      .toBe('refresh failed for [REDACTED]');
  });

  it('redacts auth key material in quoted and unquoted diagnostics without hiding public facts', () => {
    for (const key of ['recovery_secret', 'recoveryKey', 'machineKey', 'secretKey', 'claimSecret', 'pairingSecret']) {
      const secret = `private-material-for-${key}`;
      expect(redactBugReportSensitiveText(`${key}=${secret}`)).not.toContain(secret);
      expect(redactBugReportSensitiveText(JSON.stringify({ [key]: secret }))).not.toContain(secret);
    }
    // Count fields are not credential values; public terminal keys stay readable.
    expect(redactBugReportSensitiveText('publicKey=public-terminal-key tokenCount=2 secretary=contact'))
      .toBe('publicKey=public-terminal-key tokenCount=2 secretary=contact');
  });

  it('redacts npm registry auth tokens by prefix and by npmrc assignment', () => {
    const token = 'npm_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';

    expect(redactBugReportSensitiveText(`//registry.npmjs.org/:_authToken=${token}`))
      .toBe('//registry.npmjs.org/:_authToken=[REDACTED]');
    expect(redactBugReportSensitiveText(`npm ERR! using ${token} failed`))
      .toBe('npm ERR! using [REDACTED] failed');
  });

  it('redacts credentials embedded in a URL userinfo component but keeps the host', () => {
    expect(redactBugReportSensitiveText(
      'clone failed: https://oauth2:glpat-ABCDEFGHIJKLMNOPQRST@gitlab.com/acme/plugin.git',
    )).toBe('clone failed: https://[REDACTED]@gitlab.com/acme/plugin.git');
    expect(redactBugReportSensitiveText('registry ssh://git:hunter2@example.com:2222/repo'))
      .toBe('registry ssh://[REDACTED]@example.com:2222/repo');
  });

  it('redacts credential query values in diagnostic URLs while retaining safe context', () => {
    const redacted = redactBugReportSensitiveText(
      'fetch https://alice:query-userinfo@example.test/v1?access_token=query-secret&safe=yes failed',
    );

    expect(redacted).not.toContain('alice');
    expect(redacted).not.toContain('query-userinfo');
    expect(redacted).not.toContain('query-secret');
    expect(redacted).toContain('example.test');
    expect(redacted).toContain('safe=yes');
    expect(redacted).toContain('[REDACTED]');
  });

  it('redacts every segment-aware base credential label in unquoted diagnostic assignments', () => {
    const input = [
      'authorization=Bearer authorization-secret',
      'accessToken=access-token-secret',
      'refresh_token=refresh-token-secret',
      'api-key=api-key-secret',
      'clientSecret=client-secret',
      'password=password-secret',
      'cookie=cookie-secret',
      'jwt=jwt-secret',
      'private_key=private-key-secret',
      'passphrase=passphrase-secret',
      'x-user-id=user-secret',
      'chatgpt-account-id=account-secret',
      'sessionCount=7',
      'tokenCount=8',
      'secretary=meeting-notes',
    ].join(' ');

    const redacted = redactBugReportSensitiveText(input);

    for (const secret of [
      'authorization-secret',
      'access-token-secret',
      'refresh-token-secret',
      'api-key-secret',
      'client-secret',
      'password-secret',
      'cookie-secret',
      'jwt-secret',
      'private-key-secret',
      'passphrase-secret',
      'user-secret',
      'account-secret',
    ]) {
      expect(redacted).not.toContain(secret);
    }
    expect(redacted).toContain('sessionCount=7');
    expect(redacted).toContain('tokenCount=8');
    expect(redacted).toContain('secretary=meeting-notes');
  });

  it('redacts complete and unterminated quoted values after an unquoted credential label', () => {
    const complete = redactBugReportSensitiveText(
      'client_secret="first word complete-tail" sessionCount="still visible"',
    );
    expect(complete).not.toContain('first word');
    expect(complete).not.toContain('complete-tail');
    expect(complete).toContain('sessionCount="still visible"');

    const unterminated = redactBugReportSensitiveText(
      'refresh_token="first word unterminated-tail\ncontinued credential material',
    );
    expect(unterminated).not.toContain('first word');
    expect(unterminated).not.toContain('unterminated-tail');
    expect(unterminated).not.toContain('continued credential material');
    expect(unterminated).toContain('[REDACTED]');
  });

  it('redacts an AWS access key id and its paired secret access key', () => {
    expect(redactBugReportSensitiveText(
      'aws_access_key_id=AKIAIOSFODNN7EXAMPLE aws_secret_access_key=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    )).toBe('aws_access_key_id=[REDACTED] aws_secret_access_key: [REDACTED]');
  });

  it('leaves ordinary non-secret diagnostic text untouched', () => {
    const text = [
      'ENOENT: no such file or directory, open /Users/alice/projects/acme/.happier-plugin/plugin.json',
      'expected sha256:0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0',
      'see https://github.com/acme/plugin/releases/tag/v1.2.3 for details',
      'npm install failed for @acme/plugin-runtime@1.2.3',
    ].join('\n');

    expect(redactBugReportSensitiveText(text)).toBe(text);
  });

  it('stays bounded on large inputs that repeat a credential-shaped prefix', () => {
    const input = `${'https://user@host/path '.repeat(20_000)}npm_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6`;
    const startedAt = Date.now();
    const redacted = redactBugReportSensitiveText(input);

    expect(redacted).not.toContain('npm_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6');
    expect(redacted).not.toContain('https://user@host');
    expect(Date.now() - startedAt).toBeLessThan(2_000);
  });

  it('stays bounded on a long delimiter-free run that never completes a scheme', () => {
    // Every offset is a candidate scheme start; only a bounded scheme prefix
    // keeps the URL-credential pattern from rescanning the whole run each time.
    const startedAt = Date.now();

    expect(redactBugReportSensitiveText('a.b-c1+'.repeat(60_000))).toBe('a.b-c1+'.repeat(60_000));
    expect(Date.now() - startedAt).toBeLessThan(2_000);
  });
});

describe('compile failures keep the names they have to state', () => {
  // A bare AWS secret access key is 40 base64 characters carrying both cases and
  // a digit, and nothing else. This repository's `…V1`/`…Schema` convention emits
  // that exact shape by the hundred, so judging text by it destroyed 216 distinct
  // real first-party identifiers across 1,350 tracked source lines. These are
  // measured samples of that damage, and they are the reason no rule here may
  // redact a value on unlabelled length-and-alphabet evidence alone.
  const identifiers = [
    'SessionTranscriptObservationProvenanceV1',
    'ConnectedServiceCredentialRecordV1Schema',
  ];

  it('keeps a 40-character first-party identifier in the diagnostics that name it', () => {
    for (const identifier of identifiers) {
      expect(identifier).toHaveLength(40);
      expect(redactBugReportSensitiveText(identifier)).toBe(identifier);

      for (const diagnostic of [
        `error TS2322: Type 'string' is not assignable to type '${identifier}'.`,
        `error TS2305: Module '@happier-dev/protocol' has no exported member '${identifier}'.`,
        `    at ${identifier} (/Users/alice/dev/packages/protocol/src/bugs/reports/redaction.ts:12:9)`,
      ]) {
        expect(redactBugReportSensitiveText(diagnostic)).toBe(diagnostic);
      }
    }
  });

  it('keeps the absolute and repository-relative paths a failure reports', () => {
    for (const path of [
      // The plugin dev loop reports its sandbox source root by absolute path.
      '/var/folders/T/happierPluginDev1/Sources',
      'apps/cli/src/utils/crypto/aes256GcmBytes.test.ts',
      'packages/tests/src/testkit/uiE2e/cliJson.spec.ts',
      '/Users/alice/dev/packages/plugin-sdk/src/experimental/uiHostedWebBridgeV1.ts',
    ]) {
      expect(redactBugReportSensitiveText(path)).toBe(path);
      expect(redactBugReportSensitiveText(`error TS2307 in ${path}: cannot find module`))
        .toBe(`error TS2307 in ${path}: cannot find module`);
    }
  });

  it('reports a label-free AWS secret access key verbatim, and a labelled one never', () => {
    // The honest cost of the rule above: an unlabelled key has no shape this
    // redactor may act on. Every form that names itself is still removed.
    const key = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';

    expect(redactBugReportSensitiveText(`credential ${key} rejected`)).toBe(`credential ${key} rejected`);
    expect(redactBugReportSensitiveText(`aws_secret_access_key=${key}`)).toBe('aws_secret_access_key: [REDACTED]');
    expect(redactBugReportSensitiveText(`AWS_SECRET_ACCESS_KEY: ${key}`)).toBe('AWS_SECRET_ACCESS_KEY: [REDACTED]');
    expect(redactBugReportSensitiveText(`{"secret":"${key}"}`)).toBe('{"secret":"[REDACTED]"}');
  });
});

describe('JSON Web Tokens in diagnostic text', () => {
  const jwt = [
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
    'eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4ifQ',
    'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
  ].join('.');

  it('redacts a token at every delimiter its segments allow', () => {
    expect(redactBugReportSensitiveText(`authorization header carried ${jwt} and failed`))
      .toBe('authorization header carried [REDACTED] and failed');
    // A hyphen and a dot are both segment characters and both token delimiters,
    // so a token glued to either still has to go.
    expect(redactBugReportSensitiveText(`x-happier-auth-${jwt}`)).toBe('x-happier-auth-[REDACTED]');
    expect(redactBugReportSensitiveText(`payload.${jwt}`)).toBe('payload.[REDACTED]');
    expect(redactBugReportSensitiveText(`${jwt}-`)).toBe('[REDACTED]');
    expect(redactBugReportSensitiveText(`{"idToken":"${jwt}"}`)).toBe('{"idToken":"[REDACTED]"}');
  });

  it('leaves base64url text that is not a three-segment token intact', () => {
    for (const text of [
      'eyJhbGciOiJIUzI1NiJ9.short.tooshort',
      'sha384-oqVuAfXRKap7fdgcCY5uykM6+R9GqQ8K/uxy9rx7HNQlGYl1kPzQho1wx4JwY8wC',
      '3f2504e0-4f89-11d3-9a0c-0305e82c3301',
      '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0',
    ]) {
      expect(redactBugReportSensitiveText(text)).toBe(text);
    }
  });

  it('stays linear on a long run that opens a token at every hyphen', () => {
    // `-` ends a word without ending a base64url run, so the single-pattern form
    // re-scanned the whole remainder from each `-eyJ` and cost seconds on a few
    // hundred kilobytes of ordinary agent output. Doubling the input must roughly
    // double the work, not quadruple it.
    const input = `${'-eyJ'}${'A'.repeat(40)}`.repeat(8_000);
    expect(input.length).toBeGreaterThan(350_000);

    const startedAt = Date.now();
    expect(redactBugReportSensitiveText(input)).toBe(input);

    expect(Date.now() - startedAt).toBeLessThan(500);
  });

  it('stays linear on a long run whose token candidates all fail late', () => {
    const input = `${'-eyJ'}${'A'.repeat(5)}.`.repeat(48_000);
    const startedAt = Date.now();

    expect(redactBugReportSensitiveText(input)).toBe(input);

    expect(Date.now() - startedAt).toBeLessThan(500);
  });

  it.each(['\n', '\t', '\r'])('redacts a token that starts a JSON-escaped line after %j', (whitespace) => {
    // Escaped, the line break is the two characters `\` `n`, so the token's run starts with the escape letter.
    const line = JSON.stringify(`Exit code: 1${whitespace}${jwt}${whitespace}done`);
    expect(redactBugReportSensitiveText(line))
      .toBe(JSON.stringify(`Exit code: 1${whitespace}[REDACTED]${whitespace}done`));
  });

  it.each(['\n', '\t', '\r'])('keeps base64url prose and glued tokens that start a JSON-escaped line after %j', (whitespace) => {
    const prose = JSON.stringify([
      'eyJhbGciOiJIUzI1NiJ9.short.tooshort',
      'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
      `prefix_${jwt}`,
    ].join(whitespace));
    expect(redactBugReportSensitiveText(prose)).toBe(prose);
    // Only the JSON line escapes admit a token; any other escaped letter is interior to a segment.
    expect(redactBugReportSensitiveText(String.raw`\q${jwt}`)).toBe(String.raw`\q${jwt}`);
  });

  it.each([
    ['ordinary text', '', null],
    ['GitHub token', 'ghp_', '[REDACTED]'],
    ['GitHub fine-grained token', 'github_pat_', '[REDACTED]'],
    ['GitLab token', 'glpat-', '[REDACTED]'],
    ['npm token', 'npm_', '[REDACTED]'],
    ['Docker token', 'dckr_pat_', '[REDACTED]'],
    ['model-hub token', 'hf_', '[REDACTED]'],
    ['model-provider token', 'sk-', '[REDACTED]'],
    ['Slack token', 'xoxb-', '[REDACTED]'],
    ['Stripe token', 'sk_live_', '[REDACTED]'],
    ['Google OAuth token', 'ya29.', '[REDACTED]'],
  ] as const)('handles %s at the Home artifact byte budget', (_kind, prefix, redacted) => {
    // The live Home accepts 10 MiB artifacts; these valid inputs overflowed String.replace before upload.
    const input = `${prefix}${'a'.repeat(10 * 1024 * 1024 - prefix.length)}`;
    expect(redactBugReportSensitiveText(input)).toBe(redacted ?? input);
  });
});

describe('redaction stays linear on adversarial diagnostic text', () => {
  it('completes a quoted secret field that never terminates in bounded time', () => {
    // Arbitrary plugin compile-failure text reaches this redactor, so a source
    // fragment that opens a quoted secret value and then piles up escapes must
    // not make the value scan explore an exponential number of parses.
    const adversarial = `{"password":"${'\\'.repeat(40)}`;
    const startedAt = Date.now();
    const redacted = redactBugReportSensitiveText(adversarial);
    const elapsedMs = Date.now() - startedAt;

    expect(redacted).toContain('password');
    expect(elapsedMs).toBeLessThan(500);
  });

  it('completes a very long unterminated quoted value in bounded time', () => {
    const adversarial = `{"api_key":"${'a'.repeat(200_000)}`;
    const startedAt = Date.now();

    redactBugReportSensitiveText(adversarial);

    expect(Date.now() - startedAt).toBeLessThan(2_000);
  });

  it('still redacts a terminated quoted secret field and leaves its key visible', () => {
    expect(redactBugReportSensitiveText('{"password":"hunter2","port":5432}'))
      .toBe('{"password":"[REDACTED]","port":5432}');
    expect(redactBugReportSensitiveText('{"client_secret":"a\\"b\\\\c"}'))
      .toBe('{"client_secret":"[REDACTED]"}');
  });

  it.each(['client_secret: ', '_authToken=', 'aws_secret_access_key: '])(
    'preserves structured diagnostics after a labelled secret has already been redacted (%s)',
    (label) => {
      const error = redactBugReportSensitiveText(`${label}fakeReloadCredential01`);
      expect(error).toBe(`${label}[REDACTED]`);
      const diagnostic = { error, phase: 'reload' };
      const rendered = JSON.stringify(diagnostic);
      expect(JSON.parse(redactBugReportSensitiveText(rendered))).toEqual(diagnostic);
      expect(JSON.parse(JSON.parse(redactBugReportSensitiveText(JSON.stringify(rendered))))).toEqual(diagnostic);
    },
  );

  it('redacts a quoted secret value of any length, not only a bounded prefix of one', () => {
    // A repetition bound on the value scan turns every longer secret into a
    // verbatim leak, which is a worse outcome than the scan cost it avoids.
    for (const length of [4_096, 4_097, 8_000, 64_000]) {
      const secret = `A${'B'.repeat(length - 1)}`;
      const redacted = redactBugReportSensitiveText(`{"client_secret":"${secret}"}`);

      expect(redacted).not.toContain(secret);
      expect(redacted).toBe('{"client_secret":"[REDACTED]"}');
    }
  });

  it('completes repeated private-key start markers that never terminate in bounded time', () => {
    // Arbitrary plugin text can open a private-key block thousands of times and
    // never close one; no start may pay a rescan of the remaining input.
    const adversarial = '-----BEGIN A PRIVATE KEY-----'.repeat(36_000);
    const startedAt = Date.now();
    const redacted = redactBugReportSensitiveText(adversarial);
    const elapsedMs = Date.now() - startedAt;

    expect(redacted).toContain('-----BEGIN A PRIVATE KEY-----');
    expect(elapsedMs).toBeLessThan(500);
  });
});

describe('additional constructible credential shapes', () => {
  it('redacts every userinfo character when the password itself contains an at sign', () => {
    expect(redactBugReportSensitiveText('https://alice:s3cr3tP@ss@github.com/o/r'))
      .toBe('https://[REDACTED]@github.com/o/r');
    expect(redactBugReportSensitiveText('fetch https://example.com/issues?assignee=bob@acme.com failed'))
      .toBe('fetch https://example.com/issues?assignee=bob@acme.com failed');
  });

  it('redacts legacy npmrc auth assignments whose values carry no recognizable prefix', () => {
    expect(redactBugReportSensitiveText('//registry.npmjs.org/:_authToken=3f2504e0-4f89-11d3-9a0c-0305e82c3301'))
      .toBe('//registry.npmjs.org/:_authToken=[REDACTED]');
    expect(redactBugReportSensitiveText('//registry.acme.dev/:_auth=dXNlcjpwYXNzd29yZA=='))
      .toBe('//registry.acme.dev/:_auth=[REDACTED]');
    expect(redactBugReportSensitiveText('//registry.acme.dev/:_password=aHVudGVyMg=='))
      .toBe('//registry.acme.dev/:_password=[REDACTED]');
    expect(redactBugReportSensitiveText('npm ERR! _authToken missing from .npmrc'))
      .toBe('npm ERR! _authToken missing from .npmrc');
  });

  it('redacts an AWS session token alongside the paired secret access key', () => {
    expect(redactBugReportSensitiveText('AWS_SESSION_TOKEN=IQoJb3JpZ2luX2VjEHoaCXVzLWVhc3QtMSJH'))
      .toBe('AWS_SESSION_TOKEN: [REDACTED]');
    expect(redactBugReportSensitiveText('aws_secret_access_key=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'))
      .toBe('aws_secret_access_key: [REDACTED]');
    expect(redactBugReportSensitiveText('aws region us-east-1 unavailable'))
      .toBe('aws region us-east-1 unavailable');
  });

  it('redacts Slack bot tokens and incoming webhook URLs', () => {
    expect(redactBugReportSensitiveText('slack post failed for xoxb-123456789012-1234567890123-AbCdEfGhIjKlMnOpQrSt'))
      .toBe('slack post failed for [REDACTED]');
    expect(redactBugReportSensitiveText('POST https://hooks.slack.com/services/T00000000/B11111111/AbCdEfGhIjKlMnOpQrStUvWx'))
      .toBe('POST https://hooks.slack.com/services/[REDACTED]');
    expect(redactBugReportSensitiveText('see https://acme.slack.com/archives/C0123 for context'))
      .toBe('see https://acme.slack.com/archives/C0123 for context');
  });

  it('redacts Stripe secret and restricted keys but keeps publishable identifiers', () => {
    expect(redactBugReportSensitiveText('charge failed with sk_live_51H8xKqABCDEFghijkLMNOP0123456789'))
      .toBe('charge failed with [REDACTED]');
    expect(redactBugReportSensitiveText('rk_test_51H8xKqABCDEFghijkLMNOP0123456789 lacks scope'))
      .toBe('[REDACTED] lacks scope');
    expect(redactBugReportSensitiveText('pk_live_51H8xKqABCDEFghijkLMNOP0123456789 is publishable'))
      .toBe('pk_live_51H8xKqABCDEFghijkLMNOP0123456789 is publishable');
  });

  it('redacts Google API keys and GitHub fine-grained personal access tokens', () => {
    expect(redactBugReportSensitiveText('key AIzaSyA1B2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q rejected'))
      .toBe('key [REDACTED] rejected');
    expect(redactBugReportSensitiveText('auth github_pat_11ABCDEFG0abcdefghijkl_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef0123456789 failed'))
      .toBe('auth [REDACTED] failed');
    expect(redactBugReportSensitiveText('AIzaSy is not a key by itself')).toBe('AIzaSy is not a key by itself');
  });

  it('redacts a GitLab personal access token that no label or URL announces', () => {
    // A `glpat-` token only had to appear outside a clone URL to survive: the
    // generic `token` rule needs a word boundary the `GITLAB_TOKEN` underscore
    // denies it, so an environment dump published the credential verbatim.
    expect(redactBugReportSensitiveText('push rejected for glpat-ABCDEFGHIJKLMNOPQRST on gitlab.com'))
      .toBe('push rejected for [REDACTED] on gitlab.com');
    expect(redactBugReportSensitiveText('GITLAB_TOKEN=glpat-ABCDEFGHIJKLMNOPQRST'))
      .toBe('GITLAB_TOKEN=[REDACTED]');
    expect(redactBugReportSensitiveText('glpat- is the GitLab token prefix, and glpat-short is not a token'))
      .toBe('glpat- is the GitLab token prefix, and glpat-short is not a token');
  });

  it('redacts the Slack app-level and Google OAuth tokens their vendor rules missed', () => {
    // Both vendors were already covered by one prefix each — `xox…` and `AIza` —
    // and each has a second, equally distinctive credential prefix that the
    // covering rule cannot match.
    expect(redactBugReportSensitiveText('socket mode failed for xapp-1-A012BC3DE4F-1234567890123-abcdef0123456789abcdef'))
      .toBe('socket mode failed for [REDACTED]');
    expect(redactBugReportSensitiveText('refresh failed for ya29.a0AfH6SMBx0123456789abcdefghijklmnopqrstuvwxyz'))
      .toBe('refresh failed for [REDACTED]');
    expect(redactBugReportSensitiveText('xapp- and ya29 name the prefixes; neither is a credential'))
      .toBe('xapp- and ya29 name the prefixes; neither is a credential');
  });

  it('redacts the registry and model-hub tokens a local install pulls with', () => {
    // `hf_` is one of the families `redactsProcessArgs: true` already advertises
    // in apps/cli/src/daemon/local/services/inventory/provenance.ts, so a bug
    // report was disclosing a credential the process projection removes.
    expect(redactBugReportSensitiveText('docker login failed with dckr_pat_AbCdEfGhIjKlMnOpQrStUvWxYz0'))
      .toBe('docker login failed with [REDACTED]');
    expect(redactBugReportSensitiveText('model download denied for hf_0000000000000000000000000000000000'))
      .toBe('model download denied for [REDACTED]');
    expect(redactBugReportSensitiveText('docker pull ghcr.io/acme/happier:1.2.3 denied'))
      .toBe('docker pull ghcr.io/acme/happier:1.2.3 denied');
    expect(redactBugReportSensitiveText('hf_cache and dckr_pat_ are names, not values'))
      .toBe('hf_cache and dckr_pat_ are names, not values');
  });

  it('redacts a first-party Account API token that a provider transcript carries without a label', () => {
    // A tool result inside a transcript line is JSON-escaped, so `\"token\": \"…\"`
    // reaches neither the quoted-field nor the `token:` label rule.
    const bearer = `hap_v1_00000000-0000-4000-8000-000000000000_${'A'.repeat(43)}`;
    const credential = `hapc_v1_${'eyJ2IjoxfQ'.repeat(4)}`;
    const line = JSON.stringify({ type: 'function_call_output', output: JSON.stringify({ token: bearer }) });
    expect(redactBugReportSensitiveText(line)).not.toContain(bearer.slice(-43));
    expect(redactBugReportSensitiveText(`exported ${credential} for the job`)).toBe('exported [REDACTED] for the job');
    expect(redactBugReportSensitiveText(`request with ${bearer} was refused`)).toBe('request with [REDACTED] was refused');
    // The listed display prefix names a token; it is not the credential.
    expect(redactBugReportSensitiveText('revoked hap_v1_0000abcd')).toBe('revoked hap_v1_0000abcd');
  });

  it.each(['\n', '\t', '\r'])('redacts a first-party Account API token that starts a JSON-escaped line after %j', (whitespace) => {
    // Escaped, the line break is the two characters `\` `n`, so the token follows a word character.
    const bearer = `hap_v1_0f1e2d3c-4b5a-4987-a654-3210fedcba98_${'Zz09_-'.repeat(7)}Q`;
    const credential = `hapc_v1_${'eyJ2IjoxfQ'.repeat(4)}`;
    for (const token of [bearer, credential]) {
      const line = JSON.stringify({ output: `Exit code: 0${whitespace}Output:${whitespace}${token}${whitespace}` });
      expect(redactBugReportSensitiveText(line)).toBe(line.replace(token, '[REDACTED]'));
    }
    // The display prefix stays readable after an escape, and a word ending in `n` is not a boundary.
    const listed = JSON.stringify(`listed:${whitespace}hap_v1_0f1e2d3c${whitespace}run done`);
    expect(redactBugReportSensitiveText(listed)).toBe(listed);
  });

  // Every value below is a fake built from its rule's own shape.
  const lineStartSecrets = [
    ['AWS access key id', 'AKIAFAKEFAKEFAKEFAKE', 'AKIAFAKEFAKEFAKEFAKE'],
    ['GitHub token', 'ghp_FakeFakeFakeFakeFake0123', 'FakeFakeFakeFakeFake0123'],
    ['GitHub fine-grained token', 'github_pat_Fake_Fake_Fake_Fake_Fake', 'Fake_Fake_Fake_Fake_Fake'],
    ['GitLab token', 'glpat-Fake-Fake-Fake-Fake-Fake', 'Fake-Fake-Fake-Fake-Fake'],
    ['npm token', 'npm_FakeFakeFakeFakeFake01', 'FakeFakeFakeFakeFake01'],
    ['Docker token', 'dckr_pat_FakeFakeFakeFakeFake', 'FakeFakeFakeFakeFake'],
    ['model-hub token', 'hf_FakeFakeFakeFakeFake01', 'FakeFakeFakeFakeFake01'],
    ['model-provider key', 'sk-fake-fake-fake-fake-fake', 'fake-fake-fake-fake-fake'],
    ['Slack token', 'xoxb-0000-fake-fake-fake', '0000-fake-fake-fake'],
    ['Slack webhook', 'https://hooks.slack.com/services/T0FAKE/B0FAKE/fakefakefake', 'T0FAKE/B0FAKE/fakefakefake'],
    ['Stripe secret key', 'sk_live_FakeFakeFakeFake01', 'FakeFakeFakeFake01'],
    ['Google API key', `AIza${'Fake'.repeat(8)}Fak`, `${'Fake'.repeat(8)}Fak`],
    ['Google OAuth token', 'ya29.Fake.Fake.Fake.Fake.Fake', 'Fake.Fake.Fake.Fake.Fake'],
    ['bearer label', 'Bearer fakeBearerValue01', 'fakeBearerValue01'],
    ['authorization label', 'authorization: bearer fakeAuthValue01', 'fakeAuthValue01'],
    ['cookie label', 'cookie: sid=fakeCookieValue01', 'fakeCookieValue01'],
    ['x-api-key label', 'x-api-key: fakeApiKeyValue01', 'fakeApiKeyValue01'],
    ['api key label', 'api_key=fakeApiKeyValue02', 'fakeApiKeyValue02'],
    ['npmrc label', '_authToken=fakeNpmrcValue01', 'fakeNpmrcValue01'],
    ['AWS secret label', 'aws_session_token=fakeAwsValue01', 'fakeAwsValue01'],
    ['token label', 'token=fakeTokenValue01', 'fakeTokenValue01'],
    ['password label', 'password: fakePasswordValue01', 'fakePasswordValue01'],
  ] as const;

  it.each(['\n', '\t', '\r'].flatMap((whitespace) => lineStartSecrets.map((row) => [whitespace, ...row] as const)))(
    'redacts a vendor or labelled secret that starts a JSON-escaped line after %j: %s',
    (whitespace, _kind, text, secret) => {
      // Escaped, the line break is the two characters `\` `n`, so the secret follows a word character.
      const line = JSON.stringify(`Exit code: 1${whitespace}${text}${whitespace}done`);
      const redacted = redactBugReportSensitiveText(line);
      expect(redacted).not.toContain(secret);
      expect(redacted.startsWith(JSON.stringify(`Exit code: 1${whitespace}`).slice(0, -1))).toBe(true);
    },
  );

  it.each(['\n', '\t', '\r'])('keeps prose and prefix-only names that start a JSON-escaped line after %j', (whitespace) => {
    const prose = JSON.stringify([
      'hf_cache and dckr_pat_ are names',
      'glpat-short and sk-learn and AIzaSy are not keys',
      'tokenCount: 3, passwordless login, secretary=bob',
      'rerunghp_FakeFakeFakeFakeFake0123 is not at a boundary',
    ].join(whitespace));
    expect(redactBugReportSensitiveText(prose)).toBe(prose);
  });

  it('leaves real repository identifiers and prose near the new prefixes untouched', () => {
    // Each new rule keys on a distinctive literal prefix followed by a credential
    // -length body. Nothing this repository writes satisfies both.
    const text = [
      'SessionTranscriptObservationProvenanceV1',
      'ConnectedServiceCredentialRecordV1Schema',
      'packages/protocol/src/bugs/reports/redaction.ts',
      'apps/cli/src/utils/crypto/aes256GcmBytes.test.ts',
      'the gitlab, slack, google and docker integrations all reported 40 warnings',
      'dckr_pat_ and glpat- and xapp- and ya29. are prefixes, not values',
    ].join('\n');

    expect(redactBugReportSensitiveText(text)).toBe(text);
  });

  it('redacts a PEM private key body but keeps a public certificate block', () => {
    const pem = [
      '-----BEGIN RSA PRIVATE KEY-----',
      'MIIEowIBAAKCAQEA0Z3VS5JJcds3xfnygWyF0dEXAMPLEKEYBODYLINEONE',
      'AQEA0Z3VS5JJcds3xfnygWyF0dEXAMPLEKEYBODYLINETWOxyzAQAB',
      '-----END RSA PRIVATE KEY-----',
    ].join('\n');

    const redacted = redactBugReportSensitiveText(pem);
    expect(redacted).not.toContain('EXAMPLEKEYBODY');
    expect(redacted).toContain('-----BEGIN RSA PRIVATE KEY-----');
    expect(redacted).toContain('[REDACTED]');

    const certificate = '-----BEGIN CERTIFICATE-----\nMIIBkTCB+w==\n-----END CERTIFICATE-----';
    expect(redactBugReportSensitiveText(certificate)).toBe(certificate);
  });

  it('redacts a PEM private key body larger than any repetition bound', () => {
    const body = 'MIIEowIBAAKCAQEA0Z3VS5JJcds3xfnygWyF0dEXAMPLEKEYBODY'.repeat(4_000);
    const pem = `-----BEGIN RSA PRIVATE KEY-----\n${body}\n-----END RSA PRIVATE KEY-----`;

    expect(body.length).toBeGreaterThan(65_536);
    const redacted = redactBugReportSensitiveText(pem);

    expect(redacted).not.toContain('EXAMPLEKEYBODY');
    expect(redacted).toContain('-----BEGIN RSA PRIVATE KEY-----');
    expect(redacted).toContain('-----END RSA PRIVATE KEY-----');
  });

  it('redacts a truncated PEM private key whose end marker never arrives', () => {
    const truncated = '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmU';
    const redacted = redactBugReportSensitiveText(truncated);

    expect(redacted).not.toContain('b3BlbnNzaC1rZXktdjEA');
    expect(redacted).toContain('-----BEGIN OPENSSH PRIVATE KEY-----');
  });
});

describe('identifiers that must never be mistaken for secrets', () => {
  it('keeps digests, subresource integrity values, uuids, paths and prose intact', () => {
    const text = [
      'da39a3ee5e6b4b0d3255bfef95601890afd80709',
      'DA39A3EE5E6B4B0D3255BFEF95601890AFD80709',
      '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0',
      'sha384-oqVuAfXRKap7fdgcCY5uykM6+R9GqQ8K/uxy9rx7HNQlGYl1kPzQho1wx4JwY8wC',
      'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=',
      '3f2504e0-4f89-11d3-9a0c-0305e82c3301',
      '/Users/alice/projects/acme/.happier-plugin/plugin.json',
      'the build finished in 40 seconds with 3 warnings and no errors reported',
    ].join('\n');

    expect(redactBugReportSensitiveText(text)).toBe(text);
  });
});

describe('every rule redacts its secret in every context a transcript produces', () => {
  const jwt = 'eyJFakeHeader01.FakePayload01.FakeSignature01';
  // [rule, label, value, part that must be absent, readable part that must stay].
  // Every value is a fake built from its rule's own shape. A label row is
  // written `label=value` (`label: value` for header labels), a bare row alone.
  const rules: readonly (readonly [string, string | null, string, string, string | null])[] = [
    ['URL credential query', null, 'https://api.example.test/v1?access_token=fakeQueryValue01', 'fakeQueryValue01', 'api.example.test'],
    ['URL userinfo', null, 'https://fakeuser:fakeUserinfoPw01@git.example.test/r.git', 'fakeUserinfoPw01', 'git.example.test'],
    ['quoted credential assignment', 'secretKey', '"fakeSecretKeyValue01"', 'fakeSecretKeyValue01', 'secretKey'],
    ['unquoted credential assignment', 'secretKey', 'fakeSecretKeyValue02', 'fakeSecretKeyValue02', 'secretKey'],
    // A quoted value holding the other quote character and an escaped quote of
    // its own: JSON escapes the double quote but never the apostrophe.
    ['single-quoted credential assignment', 'secretKey', `'fake\\'q"x fakeSingleTail01'`, 'fakeSingleTail01', 'secretKey'],
    ['double-quoted credential assignment', 'secretKey', `"fake\\"q'x fakeDoubleTail01"`, 'fakeDoubleTail01', 'secretKey'],
    ['single-quoted password label', 'password', `'fake\\'q"x fakeSinglePw01'`, 'fakeSinglePw01', 'password'],
    ['double-quoted password label', 'password', `"fake\\"q'x fakeDoublePw01"`, 'fakeDoublePw01', 'password'],
    ['authorization bearer', 'authorization', 'bearer fakeAuthBearer01', 'fakeAuthBearer01', 'authorization'],
    ['authorization basic', 'authorization', 'basic ZmFrZUJhc2ljMDE=', 'ZmFrZUJhc2ljMDE', 'authorization'],
    ['bearer', 'header', 'Bearer fakeBearerValue01', 'fakeBearerValue01', 'Bearer'],
    ['double-quoted bearer', 'header', 'Bearer "fakeQuotedBearer01"', 'fakeQuotedBearer01', 'Bearer'],
    ['single-quoted bearer', 'header', "Bearer 'fakeQuotedBearer02'", 'fakeQuotedBearer02', 'Bearer'],
    ['quoted secret field', '"token"', '"fakeQuotedToken01"', 'fakeQuotedToken01', 'token'],
    ['cookie', 'cookie', 'sid=fakeCookieValue01', 'fakeCookieValue01', 'cookie'],
    ['x-api-key', 'x-api-key', 'fakeXApiKey01', 'fakeXApiKey01', 'x-api-key'],
    ['api key label family', 'client_secret', 'fakeClientSecret01', 'fakeClientSecret01', 'client_secret'],
    ['npmrc', '_authToken', 'fakeNpmrcValue01', 'fakeNpmrcValue01', '_authToken'],
    ['AWS label', 'aws_secret_access_key', 'fakeAwsSecret01', 'fakeAwsSecret01', 'aws_secret_access_key'],
    ['password, token and secret label', 'password', 'fakePasswordValue01', 'fakePasswordValue01', 'password'],
    ['JSON Web Token', null, jwt, 'FakeSignature01', null],
    ['Account API bearer', null, `hap_v1_0f1e2d3c-4b5a-4987-a654-3210fedcba98_${'Zz09_-'.repeat(7)}Q`, 'Zz09_-Zz09_-Zz09_-Zz09', null],
    ['Account API credential', null, `hapc_v1_${'eyJ2IjoxfQ'.repeat(4)}`, 'eyJ2IjoxfQeyJ2IjoxfQ', null],
    ['AWS access key id', null, 'AKIAFAKEFAKEFAKEFAKE', 'FAKEFAKEFAKEFAKE', null],
    ['GitHub token', null, 'ghp_FakeFakeFakeFakeFake0123', 'FakeFakeFakeFakeFake0123', null],
    ['GitHub fine-grained token', null, 'github_pat_Fake_Fake_Fake_Fake_Fake', 'Fake_Fake_Fake_Fake_Fake', null],
    ['GitLab token', null, 'glpat-Fake-Fake-Fake-Fake-Fake', 'Fake-Fake-Fake-Fake-Fake', null],
    ['npm token', null, 'npm_FakeFakeFakeFakeFake01', 'FakeFakeFakeFakeFake01', null],
    ['Docker token', null, 'dckr_pat_FakeFakeFakeFakeFake', 'FakeFakeFakeFakeFake', null],
    ['model-hub token', null, 'hf_FakeFakeFakeFakeFake01', 'FakeFakeFakeFakeFake01', null],
    ['model-provider key', null, 'sk-fake-fake-fake-fake-fake', 'fake-fake-fake-fake-fake', null],
    ['Slack token', null, 'xoxb-0000-fake-fake-fake', '0000-fake-fake-fake', null],
    ['Slack webhook', null, 'https://hooks.slack.com/services/T0FAKE/B0FAKE/fakefakefake', 'T0FAKE/B0FAKE/fakefakefake', 'hooks.slack.com/services/'],
    ['Stripe secret key', null, 'sk_live_FakeFakeFakeFake01', 'FakeFakeFakeFake01', null],
    ['Google API key', null, `AIza${'Fake'.repeat(8)}Fak`, `${'Fake'.repeat(8)}Fak`, null],
    ['Google OAuth token', null, 'ya29.Fake.Fake.Fake.Fake.Fake', 'Fake.Fake.Fake.Fake.Fake', null],
    ['PEM private key', null, '-----BEGIN RSA PRIVATE KEY-----\nFakeKeyBodyLine01\n-----END RSA PRIVATE KEY-----', 'FakeKeyBodyLine01', 'BEGIN RSA PRIVATE KEY'],
  ];
  type Row = readonly [string, string | null, string, ...unknown[]];
  const headerLabels = new Set(['authorization', 'cookie', 'x-api-key']);
  const written = ([, label, value]: Row): string => (
    label === null ? value : `${label}${headerLabels.has(label) ? ': ' : '='}${value}`
  );
  const unquoted = (text: string): string => text.replace(/^"(.*)"$/su, '$1');
  const field = ([, label, value]: Row): Record<string, string> => (
    label === null ? { output: value } : { [unquoted(label)]: unquoted(value) }
  );
  const assigned = (separator: string) => ([, label, value]: Row): string => `run ${label ?? 'SECRET_ENV'}${separator}${value} done`;
  // Text JSON-encoded `times` over: the line after the secret, `fake diagnostic
  // line`, sits on the same physical line, and `tail` is how that text ends.
  const encoded = (text: string, times: number): string => (
    times === 0 ? text : encoded(JSON.stringify(text), times - 1)
  );
  const escapedLine = (whitespace: string, times: number, indent = '') => ({
    render: (row: Row): string => encoded(`a${whitespace}${indent}${written(row)}${whitespace}fake diagnostic line`, times),
    tail: Array.from({ length: times }).reduce<string>((text) => JSON.stringify(text).slice(1), `${whitespace}fake diagnostic line`),
  });
  const escapedNewline = escapedLine('\n', 1);
  const escapedTab = escapedLine('\t', 1);
  const escapedCarriageReturn = escapedLine('\r', 1);
  const escapedNewlineTwice = escapedLine('\n', 2);
  const indentedEscapedNewline = escapedLine('\n', 1, '  ');
  const indentedEscapedNewlineTwice = escapedLine('\n', 2, '\t  ');
  const contexts: readonly (readonly [string, (row: Row) => string, string?])[] = [
    ['raw', (row) => `run failed: ${written(row)} next`],
    ['start of text', (row) => `${written(row)} next`],
    ['end of text', (row) => `run failed: ${written(row)}`],
    ['after a newline', (row) => `a\n${written(row)}\nb`],
    ['after an escaped newline', escapedNewline.render, escapedNewline.tail],
    ['after an escaped tab', escapedTab.render, escapedTab.tail],
    ['after an escaped carriage return', escapedCarriageReturn.render, escapedCarriageReturn.tail],
    ['after a newline escaped twice', escapedNewlineTwice.render, escapedNewlineTwice.tail],
    ['after an indented escaped newline', indentedEscapedNewline.render, indentedEscapedNewline.tail],
    ['after an indented newline escaped twice', indentedEscapedNewlineTwice.render, indentedEscapedNewlineTwice.tail],
    ['JSON field', (row) => JSON.stringify(field(row))],
    ['JSON encoded once', (row) => JSON.stringify(JSON.stringify(field(row)))],
    ['JSON encoded twice', (row) => JSON.stringify(JSON.stringify(JSON.stringify(field(row))))],
    ['after a colon', assigned(':')],
    ['after a colon and space', assigned(': ')],
    ['after an equals sign', assigned('=')],
    ['after a spaced equals sign', assigned(' = ')],
  ];
  // An npmrc credential is only ever written with `=`.
  const appliesTo = (rule: string, context: string): boolean => !(rule === 'npmrc' && context.includes('colon'));

  it.each(rules.flatMap((rule) => contexts
    .filter(([context]) => appliesTo(rule[0], context))
    .map(([context, render, tail]) => [rule[0], context, render(rule), rule[3], rule[4], rule[1] === null ? undefined : tail] as const)))(
    '%s: %s',
    (_rule, _context, input, secret, readable, tail) => {
      const redacted = redactBugReportSensitiveText(input);
      expect(redacted).not.toContain(secret);
      if (readable !== null) expect(redacted).toContain(readable);
      // A header, label or assignment value ends where its escaped line does, so
      // the diagnostic text after it on the same physical line survives.
      if (tail !== undefined) expect(redacted.endsWith(tail)).toBe(true);
    },
  );

  const ordinary: readonly Row[] = [
    ['prose', null, 'the build finished in 40 seconds'],
    ['count field', 'tokenCount', '3'],
    ['contact field', 'secretary', 'bob'],
    ['public key field', 'publicKey', 'public-terminal-key'],
    ['session count', 'sessionCount', '7'],
    ['subresource integrity', null, 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='],
    ['Stripe publishable key', null, 'pk_live_FakeFakeFakeFake01'],
    ['Account API token display prefix', null, 'hap_v1_0000abcd'],
    ['base64url prose', null, 'eyJhbGciOiJIUzI1NiJ9.short.tooshort'],
    ['uuid', null, '3f2504e0-4f89-11d3-9a0c-0305e82c3301'],
    ['Windows path', null, 'C:\\Users\\alice\\notes.txt'],
    // A key is judged whole: one that merely ends in or contains a secret word is
    // not a credential key.
    ['multi-word key ending in a secret word', '"reset password"', '"ordinary value"'],
    ['multi-word key containing a secret word', '"password hint"', '"ordinary value"'],
    ['multi-word key ending in token', '"the token"', '"ordinary value"'],
    ['multi-word key ending in a label', '"oauth client_secret"', '"ordinary value"'],
    ['single-quoted multi-word key', "'reset password'", "'ordinary value'"],
  ];
  it.each(ordinary.flatMap((row) => contexts.map(([context, render]) => [row[0], context, render(row)] as const)))(
    'keeps %s in %s',
    (_kind, _context, input) => {
      expect(redactBugReportSensitiveText(input)).toBe(input);
    },
  );

  it('reads a JSON line escape before a key both ways, and lets an ordinary key give up its value', () => {
    expect(redactBugReportSensitiveText('C:\\temp\\recoveryKey=fakeRecovery01')).toBe('C:\\temp\\recoveryKey=[REDACTED]');
    expect(redactBugReportSensitiveText('error: machineKey=fakeMachine01')).toBe('error: machineKey=[REDACTED]');
  });

  it('stays linear when every ordinary key is followed by another assignment', () => {
    const startedAt = Date.now();
    redactBugReportSensitiveText('a:'.repeat(500_000));
    redactBugReportSensitiveText('a:"'.repeat(500_000));
    expect(Date.now() - startedAt).toBeLessThan(2_000);
  });
});

describe('Saved Secret references are not secret material', () => {
  it('keeps a shared Saved Secret reference verbatim while a labelled secret value stays redacted', () => {
    // W2-PLATFORM-QA-164: a partial connection save returned "happier:shared-secret: [REDACTED]", so the
    // CLI continuation could not reuse the persisted reference.
    const ref = formatSharedSavedSecretRefV1('cmwiz3k1x0abcmc06resource');
    const text = JSON.stringify({ connections: { DIRECT_URL: { ref, resourceRevision: 1 } } });
    expect(redactBugReportSensitiveText(text)).toBe(text);
    expect(redactBugReportSensitiveText('secret=hunter2-value')).toBe('secret: [REDACTED]');
    expect(redactBugReportSensitiveText('x-auth-token: abc123def')).not.toContain('abc123def');
  });
});
