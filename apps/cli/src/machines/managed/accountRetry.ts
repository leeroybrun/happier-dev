import { resolveHomeTargetFromDescriptor } from '@happier-dev/cli-common/homeTarget';
import { captureManagedPendingNativeIdentity, readManagedIssuedNativeFact, createManagedNativeObservationWait,
    ManagedMachineControllerError, reconcileManagedMachine } from '@happier-dev/cli-common/machines/managed';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { resolveHostStampedAuthority } from '@happier-dev/protocol/actions/invocationAuthority';
import { MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import type { ManagedMachineActionInputV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { resolveManagedMachineEnrollmentAdminAccessV1,
    resolveManagedMachineEnrollmentAgentIsolationV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { pluginJsonValuesEqual } from '@happier-dev/protocol/plugins/contributions/jsonSchemaValues';
import { readMachineProvisionerAgentNativeSandboxSupportV1 } from '@happier-dev/protocol/plugins/contributions/machineProvisioners';
import { resolveAuthenticatedExactHomeConnectionDescriptorObservation } from '@/auth/terminalAuthEnrollmentClient';
import { fetchServerFeaturesSnapshot, type CliServerFeaturesSnapshot } from '@/features/serverFeaturesClient';
import { readCurrentAccountPluginExecutionSelection } from '@/plugins/runtime/accountPluginActivationSource';
import { logger } from '@/ui/logger';
import { openCliManagedAccountControllerContext } from './accountInspect';
import { createCliManagedAccountNativeInvocation, resolveCliManagedAccountProvisioner } from './accountNative';
import { sshPublicKey } from './bootstrapSshPublicKey';
import { runManagedMachineEnrollment } from './enrollment';
import { initializeManagedMachineEnrollmentPolicies, type ManagedEnrollmentPolicyHost } from './enrollmentPolicy';
import { materializeBootstrapCredential, readBootstrapCredentialValue } from './reconcile';

export async function executeCliManagedAccountRetry(input: Parameters<typeof openCliManagedAccountControllerContext>[0]
    & Readonly<{
        body: ManagedMachineActionInputV1<typeof MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1>;
        enrollmentPolicyHost?: Pick<ManagedEnrollmentPolicyHost, 'controller' | 'externalActionMachineRequestPrivateKey'>;
        resolveServerFeaturesSnapshot?: () => CliServerFeaturesSnapshot | undefined | Promise<CliServerFeaturesSnapshot | undefined>;
    }>) {
    const { credentials, context, serverUrl, signal } = input;
    const { homeId, managedId, expectedIntentRevision, signInAgain } = input.body;
    const { retained, hydrator, home } = await openCliManagedAccountControllerContext(input, { homeId, managedId, expectedIntentRevision });
    const { machine, requestId, guestCli } = retained;
    const selected = await readCurrentAccountPluginExecutionSelection({ pluginId: machine.launch.provider.pluginId,
        credentials, serverUrl, signal });
    if (selected.kind !== 'available') throw new ManagedMachineControllerError(selected.code);
    const provisioner = resolveCliManagedAccountProvisioner(machine, selected);
    const bootstrapCredentialKind = provisioner.bootstrapCredential?.kind ?? (provisioner.bootstrapTransport ? undefined : 'ssh');
    const operationId = context.operationAcceptance?.operationId ?? requestId;
    let credential: ReturnType<typeof readBootstrapCredentialValue> | undefined;
    const readCredential = (row: typeof machine, revision?: number) => credential ??= readBootstrapCredentialValue({
        input: { credentials, token: credentials.token, serverUrl }, options: { context, signal, requestId },
    }, row, revision);
    const result = await reconcileManagedMachine({ machine, action: MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1, requestId, signal, provisioner, signInAgain,
        home: { ...home, preparePendingAcquireBoundReport: async row => {
            const current = await home.row('current', home.correlation(row));
            const captured = captureManagedPendingNativeIdentity({ machine: hydrator.structural(row), privateMachine: row,
                current: hydrator.structural(current), privateCurrent: current, provisioner });
            return async fact => {
                const issued = readManagedIssuedNativeFact({ machine: hydrator.structural(row), privateMachine: row,
                    fact, captured, kind: 'pending-acquire', action: MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1, correlation: home.correlation });
                return await home.row('report', { ...home.correlation(issued.captured.machine), result: issued.result }, null);
            };
        } },
        createNative: (readMachine, readRevision) => ({
            bootstrapCredentialKind,
            invoke: (role, body, io) => {
                const current = readMachine();
                return createCliManagedAccountNativeInvocation({ machine: current, context, selected, provisioner, requestId, signal,
                    ...(current.bootstrapCredentialRef ? { readBootstrapCredential: async () => {
                        const material = await readCredential(current, readRevision());
                        return new TextEncoder().encode(material.value);
                    } } : {}),
                })(role, body, io);
            },
        }),
        waitForObservation: createManagedNativeObservationWait(signal),
        onReportFailure: error => logger.warn('[MANAGED MACHINE] Bootstrap outcome report failed',
            projectActionFailureCauseV1(error, MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1)),
        bootstrap: {
            readCredential: async (row, revision) => {
                const material = await readCredential(row, revision);
                return { revision: material.revision, guestHostPublicKey: material.guestHostPublicKey,
                    ...(bootstrapCredentialKind === 'ssh' ? { publicKey: sshPublicKey(material.value) } : {}) };
            },
            enroll: async ({ machine: current, carrier, native, correlation, homeCorrelation, onInstalled, resumeSetup, guestHostPublicKey, credentialRevision }) => {
                const initializePolicy = (!current.enrolledMachineId || resumeSetup)
                    && (resolveManagedMachineEnrollmentAdminAccessV1(current.enrollmentIdentity)
                        || resolveManagedMachineEnrollmentAgentIsolationV1(current.enrollmentIdentity));
                const authorization = context.externalActionExecutionAuthorization;
                const policyHost = input.enrollmentPolicyHost;
                if ((!current.enrolledMachineId && current.reviewedFacts?.setup !== undefined)
                    || (initializePolicy && (!authorization || !policyHost?.externalActionMachineRequestPrivateKey || !policyHost.controller
                        || policyHost.controller.machineId !== authorization.binding.machineId
                        || policyHost.controller.installationId !== authorization.binding.installationId || homeId !== authorization.binding.serverIdentityId))) {
                    throw new ManagedMachineControllerError('admission_unavailable');
                }
                const held = await input.resolveServerFeaturesSnapshot?.();
                const heldDescriptor = held && resolveAuthenticatedExactHomeConnectionDescriptorObservation({ snapshot: held,
                    expectedHomeServerIdentityId: homeId });
                const observed = heldDescriptor?.kind === 'available' ? heldDescriptor
                    : resolveAuthenticatedExactHomeConnectionDescriptorObservation({
                        snapshot: await fetchServerFeaturesSnapshot({ serverUrl, token: credentials.token, signal }),
                        expectedHomeServerIdentityId: homeId,
                    });
                if (observed.kind !== 'available') throw new ManagedMachineControllerError('home_identity_mismatch');
                const target = resolveHomeTargetFromDescriptor({ descriptor: observed.descriptor, authority: 'current_connection' });
                const preset = hydrator.readPresetDefinition(current);
                const readCurrentManagedRow = () => home.row('current', home.correlation(current));
                const enrolled = await runManagedMachineEnrollment({ correlation, homeCorrelation, carrier, target, guestCli,
                    replacePayload: !resumeSetup, signInAgain, accountCredentials: credentials, invocationAuthority: resolveHostStampedAuthority(context), reviewedChild: context.hostReviewedChild, onInstalled,
                    supportsAgentNativeSandbox: readMachineProvisionerAgentNativeSandboxSupportV1(provisioner, current.launch.choices),
                    presetCredentialBroker: preset?.credentialBroker, guestHostPublicKey, operationId, signal,
                }, {
                    readCurrentManagedRow,
                    ...(native ? { native } : {}),
                    materializeBootstrapCredential: async reference => {
                        if (!pluginJsonValuesEqual(reference, current.bootstrapCredentialRef)) throw new ManagedMachineControllerError('credential_unavailable');
                        return materializeBootstrapCredential({ occurrenceId: selected.custodyId, operationId, signal }, current,
                            await readCredential(current, credentialRevision));
                    },
                });
                const updated = await readCurrentManagedRow();
                if (updated.enrolledMachineId !== enrolled.machineId) throw new ManagedMachineControllerError('enrollment_retired');
                if (initializePolicy) await initializeManagedMachineEnrollmentPolicies({ ...policyHost, homeTarget: target, credentials, serverUrl },
                    updated, { context, requestId, signal }, true);
                return updated;
            },
        },
    });
    return { managedId: result.id };
}
