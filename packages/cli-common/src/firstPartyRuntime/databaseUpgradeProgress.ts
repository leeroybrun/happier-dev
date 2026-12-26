export const DATABASE_UPGRADE_STEP_ID = 'relay.install.databaseUpgrade';

export const databaseUpgradeLines = {
  start: 'Upgrading the database. Large Homes can take a while. If stopped, the upgrade resumes at the next start.',
  startMysql: 'Upgrading the MySQL database. This can take 15 minutes or longer. Do not stop it or the database: if it stops halfway, you need the backup you made before.',
  complete: 'Database upgrade complete.',
  step: (current: number, total: number, mysql: boolean) =>
    `${mysql ? 'MySQL database' : 'Database'} upgrade: step ${current} of ${total}.`,
};

export function parseDatabaseUpgradeLine(line: string | null | undefined) {
  switch (line) {
    case databaseUpgradeLines.start: return { phase: 'start', mysql: false } as const;
    case databaseUpgradeLines.startMysql: return { phase: 'start', mysql: true } as const;
    case databaseUpgradeLines.complete: return { phase: 'complete' } as const;
  }
  const step = /^(MySQL database|Database) upgrade: step ([1-9]\d*) of ([1-9]\d*)\.$/.exec(line ?? '');
  return step ? {
    phase: 'step',
    mysql: step[1] === 'MySQL database',
    current: Number(step[2]),
    total: Number(step[3]),
  } as const : null;
}

// The only records this stream forwards are the migrator's plain, newline-terminated status lines.
export function readDatabaseUpgradeOutput(onLine?: (line: string) => void): ((chunk: string) => void) | undefined {
    if (!onLine) return undefined;
    // The opening lines are longer than a step line containing two safe integers.
    const maxLength = Math.max(databaseUpgradeLines.start.length, databaseUpgradeLines.startMysql.length) + 1;
    let pending = '';
    let truncated = false;
    return (chunk) => {
        const lines = chunk.split('\n');
        const tail = lines.pop()!;
        for (const piece of lines) {
            if (!truncated) {
                const line = (pending + piece).replace(/\r$/, '');
                if (parseDatabaseUpgradeLine(line)) onLine(line);
            }
            pending = '';
            truncated = false;
        }
        if (!truncated) {
            pending += tail;
            if (pending.length > maxLength) {
                pending = '';
                truncated = true;
            }
        }
    };
}
