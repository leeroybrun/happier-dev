import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { resolveTypeScriptCliInvocation } from '../../../../../../scripts/workspaces/resolveTypeScriptCliInvocation.mjs';

import { buildEmbedSnippetsV1, type EmbedSnippetsInput } from './snippets';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../..');

const baseInput: EmbedSnippetsInput = {
    happierUrl: 'https://app.happier.dev',
    serverUrl: 'https://api.happier.dev',
    hasListingOrganization: true,
    organizationLabel: 'folder Leads · tag inbound',
    createAllowed: true,
    newChat: true,
};

// The host's own framework, which the snippets use but do not define.
const HOST_PRELUDE = `
declare const process: { env: Record<string, string | undefined> };
type HostRequest = { body: { sessionId?: string; embedPublicKey: string; reason: 'initial' | 'expiring' | 'rejected' | 'open' | 'created'; createdByTokenId?: string }; user: { id: string } };
type HostResponse = { json(value: unknown): void; sendStatus(code: number): void };
declare const app: { post(path: string, ...handlers: Array<(req: HostRequest, res: HostResponse, next?: () => void) => unknown>): void };
declare const requireSignedInUser: (req: HostRequest, res: HostResponse, next?: () => void) => void;
export {};
`;

/** Check all examples in one native compiler invocation, outside the Vitest worker's heap. */
async function compile(snippets: Record<string, string>): Promise<void> {
    const dir = await mkdtemp(path.join(tmpdir(), 'happier-embed-snippets-'));
    try {
        const packageRequire = createRequire(path.join(REPO_ROOT, 'apps/ui/package.json'));
        const reactTypes = path.dirname(packageRequire.resolve('@types/react/package.json'));
        const project = path.join(dir, 'tsconfig.json');
        await Promise.all([
            ...Object.entries(snippets).map(([name, source]) =>
                writeFile(path.join(dir, name), `${HOST_PRELUDE}\n${source}`)),
            writeFile(project, JSON.stringify({
                compilerOptions: {
                    strict: true,
                    noEmit: true,
                    skipLibCheck: true,
                    target: 'ES2022',
                    module: 'ESNext',
                    moduleResolution: 'Bundler',
                    jsx: 'react-jsx',
                    lib: ['ES2022', 'DOM'],
                    types: [],
                    paths: {
                        '@happier-dev/sdk': [path.join(REPO_ROOT, 'packages/sdk/src/index.public.ts')],
                        '@happier-dev/embed/react': [path.join(REPO_ROOT, 'packages/embed/src/react/index.tsx')],
                        react: [path.join(reactTypes, 'index.d.ts')],
                        'react/jsx-runtime': [path.join(reactTypes, 'jsx-runtime.d.ts')],
                    },
                },
                files: Object.keys(snippets),
            })),
        ]);
        const args = ['-p', project, '--pretty', 'false'];
        const invocation = resolveTypeScriptCliInvocation({ args, workspaceDir: REPO_ROOT });
        await promisify(execFile)(invocation.command,
            [...invocation.argsPrefix, ...args, ...(invocation.argsSuffix ?? []), ...(invocation.compilerThreadArgs ?? [])],
            { env: { ...process.env, ...invocation.compilerThreadEnv } },
        ).catch((error: Error & { stdout?: string; stderr?: string }) => {
            throw new Error([error.message, error.stdout, error.stderr].filter(Boolean).join('\n'), { cause: error });
        });
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

describe('embed snippets', () => {
    it.each([400, 403, 503])('projects HTTP %s from the generated credential callback without parsing a failed response', async (status) => {
        let getCredential!: (request: unknown) => Promise<unknown>;
        const source = buildEmbedSnippetsV1(baseInput).scriptTag
            .replace(/<\/?script[^>]*>/g, '').replace(/<div[^>]*><\/div>/, '').replace(/^\s*import .*$/m, '');
        const failedResponse = new Response('Access refused', { status });
        new Function('mountHappierSession', 'document', 'fetch', source)(
            (_container: unknown, options: { getCredential: typeof getCredential }) => { getCredential = options.getCredential; },
            { getElementById: () => ({}) }, async () => failedResponse,
        );
        await expect(getCredential({ reason: 'created' })).rejects.toMatchObject({
            code: status === 400 || status === 403 ? 'credential_rejected' : 'credential_unavailable',
        });
        expect(failedResponse.bodyUsed).toBe(false);
    });
    it('authorizes retry of a verified creation exchange and hands renewal to host ownership', async () => {
        let handler!: (req: { body: Record<string, unknown>; user: { id: string } }, res: { json(value: unknown): void; sendStatus(code: number): void }) => Promise<void>;
        const owned = new Set<string>();
        const mintInputs: { sessionId?: string; requireCreatedBy?: string }[] = [];
        const sdk = { embed: { createCredential: async (input: { sessionId?: string; requireCreatedBy?: string }) => {
            mintInputs.push(input);
            return { token: 'child', tokenId: 'creator', expiresAt: new Date(Date.now() + 900_000).toISOString() };
        } } };
        const source = ts.transpileModule(buildEmbedSnippetsV1(baseInput).backend.replace(/^import .*$/m, '').replaceAll('export ', ''), {
            compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
        }).outputText;
        new Function('connect', 'app', 'requireSignedInUser', 'canOpenSession', 'saveCreatedSession', 'process', source)(
            () => sdk, { post: (_path: string, _auth: unknown, callback: typeof handler) => { handler = callback; } }, () => {},
            async (_user: string, id: string) => owned.has(id), async (_user: string, id: string) => { owned.add(id); }, { env: { HAPPIER_EMBED_KEY: 'key' } });
        const responses: unknown[] = [];
        const res = { json: (value: unknown) => { responses.push(value); }, sendStatus: (code: number) => { responses.push(code); } };
        await handler({ body: { embedPublicKey: 'public' }, user: { id: 'user' } }, res);
        const request = { body: { sessionId: 'new', reason: 'created', createdByTokenId: 'creator', embedPublicKey: 'public' }, user: { id: 'user' } };
        await handler(request, res);
        await handler(request, res);
        await handler({ body: { sessionId: 'new', reason: 'expiring', embedPublicKey: 'public' }, user: { id: 'user' } }, res);
        expect(responses).toHaveLength(4);
        expect(responses).not.toContain(403);
        expect(owned.has('new')).toBe(true);
        expect(mintInputs.slice(1, 3)).toEqual([expect.objectContaining({ requireCreatedBy: 'creator' }), expect.objectContaining({ requireCreatedBy: 'creator' })]);
        expect(mintInputs[3]).not.toHaveProperty('requireCreatedBy');
        await handler({ ...request, user: { id: 'other-user' } }, res);
        expect(responses.at(-1)).toBe(403);
        expect(mintInputs).toHaveLength(4);
    });
    it('lists this embed’s chats only when it has a folder or tag to list by', () => {
        expect(buildEmbedSnippetsV1(baseInput).backend).toContain('happier.embed.listSessions(');
        expect(buildEmbedSnippetsV1({ ...baseInput, hasListingOrganization: false, organizationLabel: null }).backend)
            .not.toContain('listSessions(');
    });

    it('issues new-chat credentials only for an embed that starts new chats', () => {
        expect(buildEmbedSnippetsV1(baseInput).backend).toContain('requireCreatedBy');
        const withoutNewChat = buildEmbedSnippetsV1({ ...baseInput, newChat: false });
        expect(withoutNewChat.backend).not.toContain('requireCreatedBy');
        expect(withoutNewChat.react).not.toContain('onSessionCreated');
        expect(buildEmbedSnippetsV1({ ...baseInput, createAllowed: false }).backend).not.toContain('createSession(');
    });

    it('compiles against the SDK and embed types, and needs the host’s canOpenSession', { timeout: 240_000 }, async () => {
        const snippets = buildEmbedSnippetsV1(baseInput);
        const returningOnly = buildEmbedSnippetsV1({
            ...baseInput, newChat: false, hasListingOrganization: false, organizationLabel: null,
        });
        const withoutRule = snippets.backend
            .split('\n')
            .filter((line) => !line.includes('declare function canOpenSession'))
            .map((line) => line.includes('await canOpenSession(')
                ? `// @ts-expect-error The host must supply canOpenSession.\n${line}`
                : line)
            .join('\n');
        await compile({
            'backend.ts': snippets.backend,
            'chat.tsx': snippets.react,
            'returning-backend.ts': returningOnly.backend,
            'returning-chat.tsx': returningOnly.react,
            'without-rule.ts': withoutRule,
        });
    });
});
