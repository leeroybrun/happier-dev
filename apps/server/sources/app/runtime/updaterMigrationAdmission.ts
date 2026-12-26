import {
    PERSONAL_HOME_UPDATER_FORWARD_RECOVERY_CAPABILITY,
    PERSONAL_HOME_UPDATER_FORWARD_RECOVERY_CAPABILITY_ENV,
} from '@happier-dev/cli-common/firstPartyRuntime/server';

/** Irreversible migrations require the candidate to refuse
 * before database mutation unless the invoking updater can recover forward. */
export function readForwardRecoveryUpdaterRefusal(env: NodeJS.ProcessEnv): Error | null {
    if (String(env[PERSONAL_HOME_UPDATER_FORWARD_RECOVERY_CAPABILITY_ENV] ?? '').trim()
        !== PERSONAL_HOME_UPDATER_FORWARD_RECOVERY_CAPABILITY) {
        return new Error(
            'Update Happier on this computer first, then update the Home. Nothing was changed.',
        );
    }
    return null;
}

export function assertForwardRecoveryCapableUpdater(env: NodeJS.ProcessEnv): void {
    const refusal = readForwardRecoveryUpdaterRefusal(env);
    if (refusal) throw refusal;
}

export async function assertMysqlMigrationServerVersion(
    query: (sql: string) => PromiseLike<readonly Readonly<{ version?: unknown }>[]>,
): Promise<void> {
    const [row] = await query('SELECT VERSION() AS version');
    const version = typeof row?.version === 'string' ? row.version : '';
    const match = /^(\d+)\.(\d+)\.(\d+)(?:$|[-+])/u.exec(version);
    if (match) {
        const major = Number(match[1]);
        const minor = Number(match[2]);
        const patch = Number(match[3]);
        if (major > 8 || (major === 8 && (minor > 0 || patch >= 17))) return;
    }
    throw new Error(`Happier 0.3 requires MySQL 8.0.17 or newer. The database reported ${version || 'an unknown version'}. Nothing was changed.`);
}

export const mysqlMigrationStoppedNotice = 'The MySQL upgrade stopped before it finished. Keep all Happier servers stopped. Restore the backup you made before the upgrade, then start the upgrade again.';
