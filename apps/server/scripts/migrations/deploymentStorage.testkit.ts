import { DeploymentPendingDeployV1Schema } from '@happier-dev/protocol';
import { expect } from 'vitest';

type DeploymentStorageProvider = 'sqlite' | 'postgres' | 'mysql';
interface DeploymentStorageDatabase {
    execute(sql: string): Promise<unknown>;
    query(sql: string): Promise<Record<string, unknown>[]>;
}

/** One Environment with its selected runtime target and a receipt, which reference each other. */
async function seedDeployment(provider: DeploymentStorageProvider, db: DeploymentStorageDatabase) {
    const q = (name: string) => provider === 'mysql' ? `\`${name}\`` : `"${name}"`;
    const execute = (sql: string) => db.execute(sql.replace(/"([^"\n]+)"/g, (_match, name: string) => q(name)));
    for (const sql of [
        `INSERT INTO "Account" ("id","publicKey","updatedAt") VALUES ('owner','owner',CURRENT_TIMESTAMP)`,
        `INSERT INTO "ProjectSource" ("id","name","owner","audience","attachments","updatedAt") VALUES ('source','Source','{}','{}','{}',CURRENT_TIMESTAMP)`,
        ...['runtime-a', 'runtime-b', 'builder', 'edge', 'historical-controller'].map(id =>
            `INSERT INTO "Machine" ("id","accountId","metadata","updatedAt") VALUES ('${id}','owner','{}',CURRENT_TIMESTAMP)`),
        ...['private-environment', 'private-link', 'private-receipt'].map(id =>
            `INSERT INTO "Artifact" ("id","accountId","header","body","dataEncryptionKey","updatedAt") VALUES ('${id}','owner','','','',CURRENT_TIMESTAMP)`),
        `INSERT INTO "DeploymentEnvironment" ("id","projectSourceId","createdByAccountId","protection","purpose","deployerMode","controllerMachineId","buildMachineId","edgeMachineId","contentArtifactId","contentHeaderVersion","contentBodyVersion","updatedAt")
            VALUES ('environment','source','owner','production','standard','managers','runtime-a','builder','edge','private-environment',1,1,CURRENT_TIMESTAMP)`,
        `INSERT INTO "DeploymentTargetLink" ("id","environmentId","role","sourceKind","hostTargetId","targetKind","state","contentArtifactId","contentHeaderVersion","contentBodyVersion","createdByAccountId","updatedAt")
            VALUES ('runtime','environment','runtime','host','own-server','ownServer','deployed','private-link',1,1,'owner',CURRENT_TIMESTAMP)`,
        `INSERT INTO "DeploymentTargetLinkMachine" ("targetLinkId","machineId","position","installationId","state")
            VALUES ('runtime','runtime-b',0,'installation-b','joining'),('runtime','runtime-a',1,'installation-a','active')`,
        `UPDATE "DeploymentEnvironment" SET "runtimeTargetLinkId"='runtime' WHERE "id"='environment'`,
        `INSERT INTO "Deployment" ("id","environmentId","targetLinkId","operation","state","requestKey","requestedByAccountId","actionOperationId","contentArtifactId","contentHeaderVersion","contentBodyVersion")
            VALUES ('receipt','environment','runtime','deploy','succeeded','request','owner','operation','private-receipt',1,1)`,
        `UPDATE "DeploymentTargetLink" SET "activeDeploymentId"='receipt',"detachedAt"=CURRENT_TIMESTAMP WHERE "id"='runtime'`,
    ]) await execute(sql);
}

/** Exercise the new step against a graph populated at the preceding migration. */
export async function assertRetiredDeploymentContentUpgrade(provider: DeploymentStorageProvider, db: DeploymentStorageDatabase,
    deploy: () => Promise<unknown>) {
    const q = (name: string) => provider === 'mysql' ? `\`${name}\`` : `"${name}"`;
    const run = (sql: string) => db.execute(sql.replace(/"([^"\n]+)"/g, (_match, name: string) => q(name)));
    await seedDeployment(provider, db);
    await run(`INSERT INTO "Artifact" ("id","accountId","header","body","dataEncryptionKey","updatedAt")
        VALUES ('retired-private','owner','','','',CURRENT_TIMESTAMP)`);
    await run(`INSERT INTO "DeploymentEnvironment" ("id","projectSourceId","createdByAccountId","protection","purpose",
        "deployerMode","contentArtifactId","contentHeaderVersion","contentBodyVersion","updatedAt","deletedAt")
        VALUES ('retired-environment','source','owner','nonProduction','standard','managers','retired-private',1,1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`);
    await run(`INSERT INTO "DeploymentEnvironmentDeployer" ("environmentId","purpose","principalKind","principalId","createdByAccountId")
        VALUES ('retired-environment','deploy','account','owner','owner')`);
    await run(`INSERT INTO "DeploymentTargetLink" ("id","environmentId","role","sourceKind","hostTargetId","targetKind","state",
        "predecessorTargetLinkId","contentArtifactId","contentHeaderVersion","contentBodyVersion","createdByAccountId","updatedAt","deletedAt")
        VALUES ('retired-link','environment','runtime','host','own-server','ownServer','detached',
            'runtime','retired-private',2,3,'owner',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`);
    await run(`INSERT INTO "DeploymentDomain" ("id","environmentId","targetLinkId","state","contentArtifactId",
        "contentHeaderVersion","contentBodyVersion","createdByAccountId","updatedAt","deletedAt")
        VALUES ('retired-domain','environment','retired-link','removing','retired-private',3,4,'owner',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`);

    const tables = ['DeploymentEnvironment', 'DeploymentTargetLink', 'DeploymentDomain', 'DeploymentTargetLinkMachine', 'DeploymentEnvironmentDeployer', 'Deployment'];
    const readGraph = () => Promise.all(tables.map(table => db.query(
        `SELECT * FROM ${q(table)} ORDER BY ${table === 'DeploymentTargetLinkMachine' ? '1, 2' : '1'}`)));
    const graph = await readGraph();
    if (provider === 'sqlite') {
        // Compare the entire catalogue of indexes and outgoing foreign keys, including inbound
        // links from tables that the migration never rewrites.
        const list = (pragma: string) => Promise.all(tables.map(table => db.query(`PRAGMA ${pragma}(${q(table)})`)));
        const indexes = await list('index_list');
        const foreignKeys = await list('foreign_key_list');
        await deploy();
        expect((await list('index_list')).map(rows => rows.map(row => row.name).sort())).toEqual(
            indexes.map(rows => rows.map(row => row.name).sort()));
        const withoutSequence = (rows: Record<string, unknown>[][]) => rows.map(links => links.map(
            ({ id: _id, ...fk }) => JSON.stringify(fk, (_key, value: unknown) => typeof value === 'bigint' ? String(value) : value)).sort());
        expect(withoutSequence(await list('foreign_key_list'))).toEqual(withoutSequence(foreignKeys));
        expect(await db.query('PRAGMA foreign_key_check')).toEqual([]);
    } else {
        await deploy();
    }
    expect(await readGraph()).toEqual(graph);
    await expect(run(`UPDATE "DeploymentTargetLink" SET "state"='invalid' WHERE "id"='retired-link'`)).rejects.toThrow();
    await expect(run(`UPDATE "DeploymentDomain" SET "state"='invalid' WHERE "id"='retired-domain'`)).rejects.toThrow();
    await expect(run(`DELETE FROM "DeploymentTargetLink" WHERE "id"='retired-link'`)).rejects.toThrow();
    await expect(run(`DELETE FROM "DeploymentTargetLink" WHERE "id"='runtime'`)).rejects.toThrow();
    await expect(run(`DELETE FROM "Artifact" WHERE "id"='retired-private'`)).rejects.toThrow();
    await run(`UPDATE "DeploymentTargetLink" SET "contentArtifactId"=NULL WHERE "id"='retired-link'`);
    await expect(run(`DELETE FROM "Artifact" WHERE "id"='retired-private'`)).rejects.toThrow();
    await run(`UPDATE "DeploymentDomain" SET "contentArtifactId"=NULL WHERE "id"='retired-domain'`);
    await expect(run(`DELETE FROM "Artifact" WHERE "id"='retired-private'`)).rejects.toThrow();
    await run(`UPDATE "DeploymentEnvironment" SET "contentArtifactId"=NULL WHERE "id"='retired-environment'`);
    await run(`DELETE FROM "Artifact" WHERE "id"='retired-private'`);
    await expect(run(`DELETE FROM "Artifact" WHERE "id"='private-link'`)).rejects.toThrow();
    await run(`UPDATE "Artifact" SET "id"='updated-link' WHERE "id"='private-link'`);
    expect(await db.query(`SELECT ${q('contentArtifactId')} FROM ${q('DeploymentTargetLink')} WHERE ${q('id')}='runtime'`))
        .toEqual([{ contentArtifactId: 'updated-link' }]);
}

const acceptedExecutionColumns = ['acceptedControllerMachineId', 'acceptedControllerInstallationId', 'acceptedBuildMachineId',
    'acceptedBuildInstallationId'] as const;

/** A receipt names the Machines that ran it, without inventing them or holding a removed Machine back. */
async function assertAcceptedExecution(provider: DeploymentStorageProvider, db: DeploymentStorageDatabase) {
    const q = (name: string) => provider === 'mysql' ? `\`${name}\`` : `"${name}"`;
    const read = () => db.query(`SELECT ${acceptedExecutionColumns.map(q)} FROM ${q('Deployment')} WHERE ${q('id')}='receipt'`);
    expect(await read()).toEqual([Object.fromEntries(acceptedExecutionColumns.map(name => [name, null]))]);
    for (const column of acceptedExecutionColumns) {
        if (provider === 'sqlite') {
            expect((await db.query('PRAGMA table_info("Deployment")')).find(row => row.name === column))
                .toMatchObject({ type: 'TEXT', notnull: 0, dflt_value: null });
        } else {
            expect(await db.query(provider === 'postgres'
                ? `SELECT is_nullable,column_default FROM information_schema.columns WHERE table_schema=current_schema()
                    AND table_name='Deployment' AND column_name='${column}'`
                : `SELECT IS_NULLABLE AS is_nullable,COLUMN_DEFAULT AS column_default FROM information_schema.columns
                    WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='Deployment' AND COLUMN_NAME='${column}'`))
                .toEqual([{ is_nullable: 'YES', column_default: null }]);
        }
    }
    for (const machineColumn of ['acceptedControllerMachineId', 'acceptedBuildMachineId']) {
        const index = `Deployment_${machineColumn}_state_id_idx`;
        if (provider === 'sqlite') {
            expect((await db.query(`PRAGMA index_info('${index}')`)).map(row => row.name)).toEqual([machineColumn, 'state', 'id']);
        } else if (provider === 'mysql') {
            expect((await db.query(`SELECT COLUMN_NAME AS name FROM information_schema.statistics
                WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='Deployment' AND INDEX_NAME='${index}' ORDER BY SEQ_IN_INDEX`))
                .map(row => row.name)).toEqual([machineColumn, 'state', 'id']);
        } else {
            expect(await db.query(`SELECT indexname FROM pg_indexes WHERE schemaname=current_schema()
                AND tablename='Deployment' AND indexname='${index}'`)).toEqual([{ indexname: index }]);
        }
    }
    await db.execute(`UPDATE ${q('Deployment')} SET ${q('acceptedControllerMachineId')}='historical-controller',
        ${q('acceptedControllerInstallationId')}='historical-installation', ${q('acceptedBuildMachineId')}='historical-builder',
        ${q('acceptedBuildInstallationId')}='historical-build-installation' WHERE ${q('id')}='receipt'`);
    await db.execute(`DELETE FROM ${q('Machine')} WHERE ${q('id')}='historical-controller'`);
    expect(await read()).toEqual([{ acceptedControllerMachineId: 'historical-controller',
        acceptedControllerInstallationId: 'historical-installation', acceptedBuildMachineId: 'historical-builder',
        acceptedBuildInstallationId: 'historical-build-installation' }]);
    await db.execute(`UPDATE ${q('Deployment')} SET ${acceptedExecutionColumns.map(name => `${q(name)}=NULL`)} WHERE ${q('id')}='receipt'`);
}

async function assertDomain(provider: DeploymentStorageProvider, db: DeploymentStorageDatabase) {
    const q = (name: string) => provider === 'mysql' ? `\`${name}\`` : `"${name}"`;
    const insert = (id: string, state: string, revision = 1) => db.execute(
        `INSERT INTO ${q('DeploymentDomain')} (${['id', 'environmentId', 'targetLinkId', 'revision', 'state', 'contentArtifactId',
            'contentHeaderVersion', 'contentBodyVersion', 'createdByAccountId', 'updatedAt'].map(q)})
            VALUES ('${id}','environment','runtime',${revision},'${state}','private-link',1,1,'owner',CURRENT_TIMESTAMP)`);
    await insert('domain-removing', 'removing');
    for (const state of ['pending', 'applying', 'active', 'warning', 'failed']) await insert(`domain-${state}`, state);
    expect(await db.query(`SELECT ${['id', 'state', 'revision', 'environmentId', 'targetLinkId'].map(q)}
        FROM ${q('DeploymentDomain')} WHERE ${q('state')}='removing'`))
        .toEqual([{ id: 'domain-removing', state: 'removing', revision: 1, environmentId: 'environment', targetLinkId: 'runtime' }]);
    await expect(insert('invalid-state', 'invented')).rejects.toThrow();
    await expect(insert('invalid-revision', 'pending', 0)).rejects.toThrow();
    for (const column of ['environmentId', 'targetLinkId', 'contentArtifactId', 'createdByAccountId']) {
        await expect(db.execute(`UPDATE ${q('DeploymentDomain')} SET ${q(column)}='missing' WHERE ${q('id')}='domain-removing'`)).rejects.toThrow();
    }
    for (const column of ['contentHeaderVersion', 'contentBodyVersion']) {
        await expect(db.execute(`UPDATE ${q('DeploymentDomain')} SET ${q(column)}=0 WHERE ${q('id')}='domain-removing'`)).rejects.toThrow();
    }
    const columns = provider === 'sqlite'
        ? (await db.query('PRAGMA table_info("DeploymentDomain")')).map(row => row.name)
        : (await db.query(`SELECT ${provider === 'mysql' ? 'COLUMN_NAME AS column_name' : 'column_name'} FROM information_schema.columns
            WHERE ${provider === 'mysql' ? "TABLE_SCHEMA=DATABASE() AND TABLE_NAME='DeploymentDomain'" : "table_schema=current_schema() AND table_name='DeploymentDomain'"}`)).map(row => row.column_name);
    expect(columns.sort()).toEqual(['id', 'environmentId', 'targetLinkId', 'revision', 'state', 'contentArtifactId',
        'contentHeaderVersion', 'contentBodyVersion', 'createdByAccountId', 'capturedPlacements', 'observedAt', 'createdAt', 'updatedAt', 'deletedAt'].sort());
}

/** Storage carries the Protocol envelope without interpreting private source or trigger intent. */
async function assertPendingContent(provider: DeploymentStorageProvider, db: DeploymentStorageDatabase) {
    const q = (name: string) => provider === 'mysql' ? `\`${name}\`` : `"${name}"`;
    const read = async () => {
        const rows = await db.query(`SELECT ${q('pendingDeployContent')} FROM ${q('DeploymentEnvironment')} WHERE ${q('id')}='environment'`);
        const value = rows[0]?.pendingDeployContent;
        return typeof value === 'string' ? JSON.parse(value) as unknown : value;
    };
    expect(await read()).toBeNull();
    for (const input of [
        { t: 'plain', v: { sourceIntent: { kind: 'stored', contentRevision: 7, composeDigest: `sha256:${'a'.repeat(64)}`,
            document: "services:\n  app:\n    image: example/app:stable\n    environment:\n      LABEL: \"person's café 🚀\"\n", profiles: [], services: ['app'] },
        requestKey: 'pending-request', targetLinkId: 'runtime', actionOperationId: 'pending-operation' } },
        { t: 'encrypted', c: 'opaque-ciphertext+/=' },
    ]) {
        const envelope = DeploymentPendingDeployV1Schema.parse(input);
        const serialized = JSON.stringify(envelope);
        const json = (provider === 'mysql' ? serialized.replaceAll('\\', '\\\\') : serialized).replaceAll("'", "''");
        await db.execute(`UPDATE ${q('DeploymentEnvironment')} SET ${q('pendingDeployContent')}='${json}' WHERE ${q('id')}='environment'`);
        expect(await read()).toEqual(envelope);
    }
    await db.execute(`UPDATE ${q('DeploymentEnvironment')} SET ${q('pendingDeployContent')}=NULL WHERE ${q('id')}='environment'`);
    expect(await read()).toBeNull();
    if (provider === 'sqlite') {
        const columns = await db.query('PRAGMA table_info("DeploymentEnvironment")');
        expect(columns.find(column => column.name === 'pendingDeployContent')).toMatchObject({ type: 'JSONB', notnull: 0, dflt_value: null });
    } else {
        const columns = await db.query(provider === 'postgres'
            ? `SELECT data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema=current_schema()
                AND table_name='DeploymentEnvironment' AND column_name='pendingDeployContent'`
            : `SELECT DATA_TYPE AS data_type,IS_NULLABLE AS is_nullable,COLUMN_DEFAULT AS column_default FROM information_schema.columns
                WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='DeploymentEnvironment' AND COLUMN_NAME='pendingDeployContent'`);
        expect(columns).toEqual([{ data_type: provider === 'postgres' ? 'jsonb' : 'json', is_nullable: 'YES', column_default: null }]);
    }
}

async function assertTargetIdentity(provider: DeploymentStorageProvider, db: DeploymentStorageDatabase) {
    const q = (name: string) => provider === 'mysql' ? `\`${name}\`` : `"${name}"`;
    const quote = (value: string | null) => value === null ? 'NULL' : `'${value.replaceAll("'", "''")}'`;
    const link = (id: string, role: string, sourceKind: string, targetKind: string, hostTargetId: string | null,
        pluginId: string | null, contributionLocalId: string | null) => db.execute(`INSERT INTO ${q('DeploymentTargetLink')}
            (${['id', 'environmentId', 'role', 'sourceKind', 'targetKind', 'hostTargetId', 'pluginId', 'contributionLocalId', 'state',
                'contentArtifactId', 'contentHeaderVersion', 'contentBodyVersion', 'createdByAccountId', 'updatedAt'].map(q)})
            VALUES (${quote(id)},'environment',${[role, sourceKind, targetKind, hostTargetId, pluginId, contributionLocalId].map(quote)},
                'configured','private-link',1,1,'owner',CURRENT_TIMESTAMP)`);
    // targetKind remains the descriptor's generic nonempty identifier, not a new provider enum.
    await link('plugin-runtime', 'runtime', 'plugin', 'contributor-runtime', null, 'example.deploy', 'runtime');
    await link('plugin-data', 'data', 'plugin', 'contributor-data', null, 'example.deploy', 'data');
    expect(await db.query(`SELECT ${['id', 'role', 'hostTargetId', 'pluginId', 'contributionLocalId'].map(q)}
        FROM ${q('DeploymentTargetLink')} WHERE ${q('sourceKind')}='plugin' ORDER BY ${q('id')}`)).toEqual([
        { id: 'plugin-data', role: 'data', hostTargetId: null, pluginId: 'example.deploy', contributionLocalId: 'data' },
        { id: 'plugin-runtime', role: 'runtime', hostTargetId: null, pluginId: 'example.deploy', contributionLocalId: 'runtime' },
    ]);
    const refused: readonly Parameters<typeof link>[] = [
        ['mixed-host', 'runtime', 'host', 'ownServer', 'own-server', 'example.deploy', 'runtime'],
        ['mixed-plugin', 'runtime', 'plugin', 'contributor-runtime', 'fake-host', 'example.deploy', 'runtime'],
        ['missing-host', 'runtime', 'host', 'ownServer', null, null, null],
        ['missing-plugin', 'runtime', 'plugin', 'contributor-runtime', null, null, 'runtime'],
        ['missing-contribution', 'data', 'plugin', 'contributor-data', null, 'example.deploy', null],
        ['blank-plugin', 'data', 'plugin', 'contributor-data', null, '   ', 'data'],
        ['blank-kind', 'data', 'plugin', '   ', null, 'example.deploy', 'data'],
        ['host-data', 'data', 'host', 'ownServer', 'own-server', null, null],
        ['unknown-role', 'other', 'plugin', 'contributor-data', null, 'example.deploy', 'data'],
    ];
    for (const input of refused) {
        await expect(link(...input)).rejects.toThrow();
    }
    await expect(db.execute(`UPDATE ${q('DeploymentTargetLink')} SET ${q('revision')}=0 WHERE ${q('id')}='runtime'`)).rejects.toThrow();
    await expect(db.execute(`UPDATE ${q('DeploymentTargetLink')} SET ${q('state')}='unknown' WHERE ${q('id')}='runtime'`)).rejects.toThrow();
    await expect(db.execute(`UPDATE ${q('DeploymentTargetLink')} SET ${q('contentBodyVersion')}=0 WHERE ${q('id')}='runtime'`)).rejects.toThrow();
    for (const column of ['environmentId', 'activeDeploymentId', 'contentArtifactId', 'createdByAccountId', 'machineId']) {
        await expect(db.execute(`UPDATE ${q('DeploymentTargetLink')} SET ${q(column)}='missing' WHERE ${q('id')}='plugin-data'`)).rejects.toThrow();
    }
    // Ordered membership keeps one position and one row per existing Machine.
    const member = (machineId: string, position: number) => db.execute(`INSERT INTO ${q('DeploymentTargetLinkMachine')}
        (${['targetLinkId', 'machineId', 'position', 'installationId', 'state'].map(q)}) VALUES ('runtime','${machineId}',${position},'other','joining')`);
    await expect(member('builder', 0)).rejects.toThrow();
    await expect(member('runtime-a', 2)).rejects.toThrow();
    await expect(member('missing', 2)).rejects.toThrow();
    await expect(db.execute(`UPDATE ${q('DeploymentEnvironment')} SET ${q('edgeMachineId')}='missing' WHERE ${q('id')}='environment'`)).rejects.toThrow();
    for (const [table, id] of [['Machine', 'runtime-a'], ['Machine', 'runtime-b'], ['Machine', 'builder'], ['Machine', 'edge'],
        ['ProjectSource', 'source']] as const) {
        await expect(db.execute(`DELETE FROM ${q(table)} WHERE ${q('id')}='${id}'`), `${table} ${id}`).rejects.toThrow();
    }
    await expect(db.execute(`DELETE FROM ${q('DeploymentTargetLink')} WHERE ${q('id')}='runtime'`)).rejects.toThrow();
    await expect(db.execute(`DELETE FROM ${q('Deployment')} WHERE ${q('id')}='receipt'`)).rejects.toThrow();
    const linkColumns = provider === 'sqlite'
        ? (await db.query(`PRAGMA table_info('DeploymentTargetLink')`)).map(row => row.name)
        : (await db.query(`SELECT ${provider === 'mysql' ? 'COLUMN_NAME AS column_name' : 'column_name'} FROM information_schema.columns
            WHERE ${provider === 'mysql' ? "TABLE_SCHEMA=DATABASE() AND TABLE_NAME='DeploymentTargetLink'" : "table_schema=current_schema() AND table_name='DeploymentTargetLink'"}`)).map(row => row.column_name);
    for (const name of ['providerAccountId', 'providerResourceId', 'providerEnvironment', 'providerComparisonKey', 'machines']) expect(linkColumns).not.toContain(name);
    await db.execute(`UPDATE ${q('DeploymentTargetLink')} SET ${q('predecessorTargetLinkId')}='runtime' WHERE ${q('id')}='plugin-runtime'`);
    await expect(db.execute(`UPDATE ${q('DeploymentTargetLink')} SET ${q('predecessorTargetLinkId')}='missing' WHERE ${q('id')}='plugin-data'`)).rejects.toThrow();
}

async function assertChosenDeployers(provider: DeploymentStorageProvider, db: DeploymentStorageDatabase) {
    const q = (name: string) => provider === 'mysql' ? `\`${name}\`` : `"${name}"`;
    const insert = (kind: string, id: string, { purpose = 'deploy', team = kind === 'group' ? 'team' : null, environment = 'environment', creator = 'owner' }: Partial<{
        purpose: string; team: string | null; environment: string; creator: string }> = {}) => db.execute(
        `INSERT INTO ${q('DeploymentEnvironmentDeployer')} (${['environmentId', 'purpose', 'principalKind', 'principalId', 'principalTeamId', 'createdByAccountId'].map(q)})
            VALUES ('${environment}','${purpose}','${kind}','${id}',${team === null ? 'NULL' : `'${team}'`},'${creator}')`);
    for (const kind of ['account', 'team', 'group']) await insert(kind, 'same-id');
    await insert('account', 'same-id', { purpose: 'dataEdit' });
    await expect(insert('account', 'same-id')).rejects.toThrow();
    await expect(insert('teamGroup', 'unknown-kind')).rejects.toThrow();
    await expect(insert('group', 'group-without-team', { team: null })).rejects.toThrow();
    await expect(insert('account', 'unknown-purpose', { purpose: 'other' })).rejects.toThrow();
    await expect(insert('account', 'missing-environment', { environment: 'missing' })).rejects.toThrow();
    await expect(insert('account', 'missing-creator', { creator: 'missing' })).rejects.toThrow();
}

/** The relational contract of every Deployment table, on an empty database with the final schema. */
export async function assertDeploymentStorage(provider: DeploymentStorageProvider, db: DeploymentStorageDatabase) {
    await seedDeployment(provider, db);
    await assertPendingContent(provider, db);
    await assertTargetIdentity(provider, db);
    await assertChosenDeployers(provider, db);
    await assertAcceptedExecution(provider, db);
    await assertDomain(provider, db);
}
