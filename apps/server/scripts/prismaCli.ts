import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { resolveServerScriptCommandInvocation } from "./runCommand";

type PrismaCliEntrypointState = "healthy" | "missing" | "recursive_shell_wrapper";

const PRISMA_CLI_REPAIR_INSTALL_ARGS = ["install", "--force", "--ignore-scripts", "--prod=false"] as const;

type EnsurePrismaCliReadyParams = Readonly<{
    serverRoot: string;
    entryPath?: string;
    env?: NodeJS.ProcessEnv;
    quiet?: boolean;
    fileExists?: (path: string) => Promise<boolean>;
    readText?: (path: string) => Promise<string>;
    installFn?: (params: Readonly<{ repoRoot: string; env: NodeJS.ProcessEnv; quiet: boolean }>) => Promise<void>;
}>;

type PrismaCommandOutput = Readonly<{ onStdoutLine?: (line: string) => void }>;

type RunPrismaCliParams = PrismaCommandOutput & Readonly<{
    serverRoot: string;
    args: readonly string[];
    /** A Prisma CLI other than the server's `prisma` package (the migrator, see prismaMigrateCli.ts). */
    entryPath?: string;
    env?: NodeJS.ProcessEnv;
    quiet?: boolean;
}>;

type ResolveCommandOptions = Readonly<{
    platform?: NodeJS.Platform;
    processExecPath?: string;
    comspec?: string | null;
}>;

type CommandInvocation = ReturnType<typeof resolveServerScriptCommandInvocation>;

export function resolveServerWorkspaceRoot(importMetaUrl: string): string {
    return resolve(dirname(fileURLToPath(importMetaUrl)), "..");
}

function uniquePaths(values: string[]): string[] {
    return [...new Set(values.map((value) => String(value ?? "").trim()).filter(Boolean))];
}

function prependPathEntry(currentPath: string | undefined, entries: string[]): string {
    const delimiter = process.platform === "win32" ? ";" : ":";
    const current = String(currentPath ?? "")
        .split(delimiter)
        .map((value) => String(value ?? "").trim())
        .filter(Boolean);
    return [...uniquePaths(entries), ...current.filter((value) => !entries.includes(value))].join(delimiter);
}

export function buildPrismaCliEnv(params: Readonly<{ serverRoot: string; env?: NodeJS.ProcessEnv }>): NodeJS.ProcessEnv {
    const serverRoot = resolve(params.serverRoot);
    const repoRoot = resolve(serverRoot, "..", "..");
    const env: NodeJS.ProcessEnv = { ...(params.env ?? process.env) };
    const pathEntries = [
        resolve(serverRoot, "node_modules", ".bin"),
        resolve(repoRoot, "node_modules", ".bin"),
    ];
    env.PATH = prependPathEntry(env.PATH, pathEntries);
    return env;
}

export function classifyPrismaCliEntrypointSource(params: Readonly<{ entryPath: string; source: string }>): PrismaCliEntrypointState {
    const entryPath = resolve(params.entryPath);
    const source = String(params.source ?? "");
    if (!source.trim()) {
        return "missing";
    }
    const lines = source.split(/\r?\n/);
    const firstLine = lines[0] ?? "";
    if (/^#!.*\bnode(?:\s|$)/i.test(firstLine) || !firstLine.startsWith("#!")) {
        return "healthy";
    }
    if (/^#!\/bin\/sh\b/.test(firstLine)) {
        const execLine = lines[1] ?? "";
        const match = execLine.match(/exec\s+"[^"]+"\s+"([^"]+)"/);
        if (match?.[1] && resolve(match[1]) === entryPath) {
            return "recursive_shell_wrapper";
        }
    }
    return "healthy";
}

function defaultFileExists(path: string): Promise<boolean> {
    return Promise.resolve(existsSync(path));
}

async function readPrismaCliEntrypointState(params: Readonly<{
    entryPath: string;
    fileExists: (path: string) => Promise<boolean>;
    readText: (path: string) => Promise<string>;
}>): Promise<PrismaCliEntrypointState> {
    const exists = await params.fileExists(params.entryPath);
    if (!exists) {
        return "missing";
    }
    const source = await params.readText(params.entryPath);
    return classifyPrismaCliEntrypointSource({ entryPath: params.entryPath, source });
}

export function resolvePrismaCliRepairInstallInvocation(
    env: NodeJS.ProcessEnv,
    options: ResolveCommandOptions = {},
): CommandInvocation {
    return resolveServerScriptCommandInvocation("pnpm", PRISMA_CLI_REPAIR_INSTALL_ARGS, env, options);
}

/** Connection strings in a tool's refusal must not reach logs or callers. */
function redactUrlCredentials(text: string): string {
    return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/giu, "$1<redacted>@");
}

function runInvocation(
    invocation: CommandInvocation,
    options: Readonly<{ cwd: string; env: NodeJS.ProcessEnv; quiet: boolean; errorCommand: string }> & PrismaCommandOutput,
): Promise<void> {
    return new Promise((resolvePromise, reject) => {
        const child = spawn(invocation.command, invocation.args, {
            cwd: options.cwd,
            env: options.env as Record<string, string>,
            // A quiet caller still needs the tool's own refusal; keep stderr for the error.
            stdio: options.onStdoutLine
                ? ["ignore", "pipe", options.quiet ? "pipe" : "inherit"]
                : options.quiet ? ["ignore", "ignore", "pipe"] : "inherit",
            shell: false,
            ...(invocation.windowsVerbatimArguments
                ? { windowsVerbatimArguments: invocation.windowsVerbatimArguments }
                : {}),
        });
        if (child.stdout && options.onStdoutLine) {
            createInterface({ input: child.stdout, crlfDelay: Infinity }).on("line", options.onStdoutLine);
        }
        let stderr = "";
        child.stderr?.setEncoding("utf8");
        child.stderr?.on("data", (chunk: string) => { stderr += chunk; });
        child.on("error", reject);
        child.on("close", (code) => {
            if (code === 0) {
                resolvePromise();
                return;
            }
            const reason = redactUrlCredentials(stderr.trim());
            reject(new Error(`${options.errorCommand} exited with code ${code}${reason ? `:\n${reason}` : ""}`));
        });
    });
}

function run(command: string, args: readonly string[], options: Readonly<{ cwd: string; env: NodeJS.ProcessEnv; quiet: boolean }> & PrismaCommandOutput): Promise<void> {
    const invocation = resolveServerScriptCommandInvocation(command, args, options.env);
    return runInvocation(invocation, { ...options, errorCommand: command });
}

function resolvePrismaCliEntrypoint(serverRoot: string): string {
    const req = createRequire(resolve(serverRoot, "package.json"));
    return req.resolve("prisma/build/index.js");
}

async function defaultInstallFn(params: Readonly<{ repoRoot: string; env: NodeJS.ProcessEnv; quiet: boolean }>): Promise<void> {
    await runInvocation(resolvePrismaCliRepairInstallInvocation(params.env), {
        cwd: params.repoRoot,
        env: params.env,
        quiet: params.quiet,
        errorCommand: "pnpm",
    });
}

export async function ensurePrismaCliReady(params: EnsurePrismaCliReadyParams): Promise<Readonly<{ entryPath: string; repaired: boolean }>> {
    const serverRoot = resolve(params.serverRoot);
    const repoRoot = resolve(serverRoot, "..", "..");
    const entryPath = resolve(params.entryPath ?? resolvePrismaCliEntrypoint(serverRoot));
    const env = { ...(params.env ?? process.env) };
    const quiet = Boolean(params.quiet);
    const fileExists = params.fileExists ?? defaultFileExists;
    const readText = params.readText ?? ((path: string) => readFile(path, "utf8"));
    const installFn = params.installFn ?? defaultInstallFn;

    const initialState = await readPrismaCliEntrypointState({ entryPath, fileExists, readText });
    if (initialState === "healthy") {
        return { entryPath, repaired: false };
    }

    await installFn({ repoRoot, env, quiet });

    const repairedState = await readPrismaCliEntrypointState({ entryPath, fileExists, readText });
    if (repairedState !== "healthy") {
        throw new Error(
            `[prisma-cli] Prisma CLI entrypoint is unusable after repair attempt (${repairedState}): ${entryPath}`,
        );
    }
    return { entryPath, repaired: true };
}

export async function runPrismaCli(params: RunPrismaCliParams): Promise<void> {
    const env = buildPrismaCliEnv({ serverRoot: params.serverRoot, env: params.env });
    const { entryPath } = await ensurePrismaCliReady({
        serverRoot: params.serverRoot,
        entryPath: params.entryPath,
        env,
        quiet: params.quiet,
    });
    await run(process.execPath, [entryPath, ...params.args], {
        cwd: params.serverRoot,
        env,
        quiet: Boolean(params.quiet),
        onStdoutLine: params.onStdoutLine,
    });
}
