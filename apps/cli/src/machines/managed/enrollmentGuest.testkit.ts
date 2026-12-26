import { readActiveMachineId } from '@/daemon/machineIdentity/machineRegistrationStore';
import { writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';

/** Source guest process: real pairing, claim, credential persistence and Machine registration. */
export async function runEnrollmentGuestBoundary(command: 'request' | 'wait', args: string[], resultPath: string, serverUrl: string, input = ''): Promise<void> {
    // Request does not need the Machine/session runtime graph. Loading that
    // unrelated graph before the short request command distorted its OS budget.
    if (command === 'request') {
        const { handleAuthRequest } = await import('@/cli/commands/auth/request');
        return handleAuthRequest(args, undefined, Readable.from([input]));
    }
    const { handleAuthWait } = await import('@/cli/commands/auth/wait');
    await handleAuthWait(args);
    const { readStoredCredentials } = await import('@/persistence');
    const { readInstallationIdentityIfExistsSync, readOrCreateInstallationXWingSeed } = await import('@/daemon/identity/store');
    const { ApiClient } = await import('@/api/api');
    const { ensureMachineRegistered } = await import('@/api/machine/ensureMachineRegistered');
    const { initialMachineMetadata } = await import('@/daemon/machine/metadata');
    const { runWithServerHttpBaseUrl } = await import('@/api/client/serverHttpBaseUrl');
    const { encodeBase64 } = await import('@/api/encryption');
    const credentials = await readStoredCredentials();
    const installation = readInstallationIdentityIfExistsSync();
    const machineId = await readActiveMachineId();
    if (!credentials || !installation || !machineId) throw new Error('Guest enrollment did not persist its identity');
    const { readRestrictedMachineCredentialScope } = await import('@/auth/restrictedMachineCredentialScope');
    const finish = async (machineEncryptionKey: Uint8Array) => await writeFile(resultPath, JSON.stringify({ machineId, installation, daemonToken: credentials.token,
        installationXWingSeed: encodeBase64(await readOrCreateInstallationXWingSeed(installation)),
        machineEncryptionKey: encodeBase64(machineEncryptionKey) }), { mode: 0o600 });
    const scope = readRestrictedMachineCredentialScope(credentials.token);
    if (scope) {
        // A daemon with a restricted sign-in reads its own computer and never registers it again.
        const { readRestrictedMachineStartup } = await import('@/api/machine/readRestrictedMachineStartup');
        const { dataKey } = await runWithServerHttpBaseUrl(serverUrl, async () => readRestrictedMachineStartup({ credentials, scope, machineId }));
        if (!dataKey) throw new Error('The restricted guest must have its own Machine key');
        return await finish(dataKey);
    }
    // The daemon starts next and registers again: that is what confirms this computer's own key under the Account.
    const { machine } = await runWithServerHttpBaseUrl(serverUrl, async () => ensureMachineRegistered({ api: await ApiClient.create(credentials),
        machineId, metadata: initialMachineMetadata, caller: 'startDaemon', publishInstallationKeySelfBinding: true }));
    if (machine.encryptionMode === 'plain') throw new Error('The S0 guest must retain its E2EE Machine content');
    await finish(machine.encryptionKey);
}
