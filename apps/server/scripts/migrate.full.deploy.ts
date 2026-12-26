import { deployServerMigrations } from "../sources/migrations/deployServerMigrations";
import { resolveServerWorkspaceRoot } from "./prismaCli";
import { runPrismaMigrateCli } from "./prismaMigrateCli";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { resolveMigrationEnv } from "./migrationEnv";

export async function runPostgresMigrationDeploy(environment: NodeJS.ProcessEnv = process.env): Promise<void> {
    const env = resolveMigrationEnv(environment, "postgres");
    const serverRoot = resolveServerWorkspaceRoot(import.meta.url);
    await deployServerMigrations({
        provider: "postgres",
        databaseUrl: String(env.DATABASE_URL ?? "").trim(),
        env,
        migrationsDir: join(serverRoot, "prisma", "migrations"),
        schemaPath: join(serverRoot, "prisma", "schema.prisma"),
        deploy: (stage, progress) => runPrismaMigrateCli({ serverRoot, schemaPath: stage.schemaPath!, args: ["deploy"], env, onStdoutLine: progress?.onPrismaStdoutLine }),
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    runPostgresMigrationDeploy().catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
