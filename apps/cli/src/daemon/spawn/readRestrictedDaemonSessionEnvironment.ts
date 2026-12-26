import { isPluginError } from '@happier-dev/plugin-sdk/errors';
import type { ExternalActionExecutionAuthorizationBindingV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { machineSecretGrantSubjectKey } from '@happier-dev/protocol/deployments/machineSecretGrantV1';
import type { MachineSessionSecretGrantContentV1 } from '@happier-dev/protocol/deployments/machineSessionSecretGrantV1';
import { listSelectedProviderSessionGrantsV1 } from '@happier-dev/protocol/providers/connections/selectedConnectionV1';
import type { StartProjectV1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import type { readRestrictedSpawnConnectedServiceSelectionV1, readRestrictedSpawnSavedSecretSelectionV1, readRestrictedSpawnTeamSelectionV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1';
import type { RestrictedSessionStartValuesV1 } from '@happier-dev/protocol/sessions/creation/restrictedSessionStartValuesV1';
import { listStartToolKeysV1, listToolServerSecretRefsV1 } from '@happier-dev/protocol/sessions/creation/restrictedStartToolServersV1';
import type { SessionTeamCredentialBindingIntentV1 } from '@happier-dev/protocol/teams/credentials/sessionBindingIntentV1';
import type { SessionSecretGrantWithheldV1 } from '@happier-dev/protocol/deployments/machineSessionSecretGrantV1';

import type { ApiMachineClient } from '@/api/apiMachine';
import { createSessionDataKeyCipher } from '@/api/encryption';
import { readOrCreateInstallationXWingSeed } from '@/daemon/identity/store';
import { readConfirmedRestrictedMachineInstallation, readUnsignedRestrictedMachineInstallation } from '@/daemon/machineIdentity/pairedInstallationBinding';
import type { StartSkills } from '@/prompts/skills/runtime/startSkills';
import { readInstalledRestrictedSessionGrants } from '@/session/transport/http/restrictedSessionGrantRead';

import type { readRestrictedSessionHttpAuthority } from './commitRestrictedDaemonSessionBirth';
import type { openRestrictedDaemonSession } from './resolveRestrictedDaemonSessionAttach';

export type RestrictedDaemonSessionConnectedServiceGrant = Readonly<{
  account: Readonly<{ service: Readonly<{ pluginId: string; localId: string }>; accountId: string }>;
  content: Extract<MachineSessionSecretGrantContentV1, { kind: 'connectedService' }>;
}>;

type TeamSelection = NonNullable<ReturnType<typeof readRestrictedSpawnTeamSelectionV1>>[number];
type TeamPurposeSelection = Extract<TeamSelection, { pick: { slot: { kind: 'connected_service_purpose' } } }>;
type TeamModelSelection = Exclude<TeamSelection, TeamPurposeSelection>;
type TeamGrantContent = Extract<MachineSessionSecretGrantContentV1, { kind: 'teamCredential' }>;

/** A member's direct Team pick on this Session with the material their own device opened and sealed to this Machine. */
export type RestrictedDaemonSessionTeamGrant = Readonly<{
  pick: TeamPurposeSelection['pick'];
  disclosedMember: TeamPurposeSelection['direct']['use']['disclosedMember'];
  content: TeamGrantContent;
}>;

/** The member's Team model on this Session, as their Home recorded it. A direct one comes with its material, a brokered one is reached with their sign-in. */
export type RestrictedDaemonSessionTeamModel = Readonly<{
  binding: TeamModelSelection['pick'];
  material?: TeamGrantContent['payload'];
}>;

/** What a Restricted birth's own grants carry: secret values by name, each picked connected account's credential by service, each direct Team pick's material, the Skills chosen for the Session, and the person's Project. */
export type RestrictedDaemonSessionGrants = Readonly<{
  environment: Readonly<Record<string, string>>;
  connectedServices: ReadonlyMap<string, RestrictedDaemonSessionConnectedServiceGrant>;
  teamCredentials: readonly RestrictedDaemonSessionTeamGrant[];
  teamModel?: RestrictedDaemonSessionTeamModel;
  startSkills?: StartSkills;
  startProject?: StartProjectV1;
  signIn?: Extract<MachineSessionSecretGrantContentV1, { kind: 'requesterSignIn' }>['credentials'];
}>;

/** The start says that the person's Project comes along, and it isn't there. Their App brings it when they open the Session. */
export const startProjectMissing = { code: 'project_account_rows_unavailable',
  message: "The settings of your Project aren't on this computer. Open the Session in the App to bring them." } as const;

/** Names what uses each missing Saved Secret, and what the person can do when the secret remains unavailable. */
export function describeMissingStartSecrets(names: readonly string[], startValues: RestrictedSessionStartValuesV1 | undefined, reopening: boolean): string {
  const { mcp, provider } = startValues ?? {};
  const toolKeys = new Map(mcp && listStartToolKeysV1(mcp).map(({ name, ref }) => [name, ref]));
  const providerKeys = new Set(provider && listSelectedProviderSessionGrantsV1(provider).map(({ name }) => name));
  const users = names.flatMap(name => {
    const ref = toolKeys.get(name);
    if (ref !== undefined) return mcp!.servers.flatMap(server =>
      server.entry && listToolServerSecretRefsV1(server.entry).includes(ref) ? [`the tool server "${server.name}"`] : []);
    return providerKeys.has(name) ? [`the provider "${provider!.catalog.connections[0]!.displayName ?? name}"`] : [`"${name}"`];
  });
  return `The saved secret for ${[...new Set(users)].join(', ')} isn't available. ${reopening ? 'Start a new Session.' : 'Save it again or start without it.'}`;
}

/** What the start chose and its Home doesn't have: the person's Project alone, their Team credential, or the selected Saved Secrets by their names. */
type MissingSessionGrants = Readonly<{ projectMissing: true } | { teamCredentialMissing: true } | { missingSecretNames: readonly string[] }>;

/** One read of the new Session's grants: every selected Saved Secret and connected account, or what is missing. `null` says no more. */
export async function readRestrictedDaemonSessionEnvironment(input: Readonly<{
  sessionId: string;
  binding: ExternalActionExecutionAuthorizationBindingV1;
  authority: NonNullable<ReturnType<typeof readRestrictedSessionHttpAuthority>>;
  token: string;
  selection: NonNullable<ReturnType<typeof readRestrictedSpawnSavedSecretSelectionV1>>;
  /** The selected names a stopped Session goes on without: its tool servers' own secrets. */
  optionalSecretNames?: readonly string[];
  /** The picked connected account per service, delivered as this Session's own grant. */
  connectedSelection: NonNullable<ReturnType<typeof readRestrictedSpawnConnectedServiceSelectionV1>>;
  /** The member's Team picks; each direct one is delivered as this Session's own grant. */
  teamSelection: readonly TeamSelection[];
  /** The Team model their Home recorded for this Session, read with the member's own sign-in. */
  readRecordedTeamModel?: (sessionId: string, signal?: AbortSignal) => Promise<SessionTeamCredentialBindingIntentV1 | null | undefined>;
  /** The variables whose values the start itself brought, delivered as this Session's own grant. */
  suppliedSecretNames: readonly string[];
  /** The Skills the start names; those with a version bring their files in one grant. */
  chosenSkills: StartSkills['chosen'];
  /** The start brought the person's own Project, delivered as this Session's own grant. */
  bringsProject: boolean;
  /** Reads the sign-in the person's device brought again for a Session whose own one ended. */
  bringsSignIn?: boolean;
  /** Opens this Session with the key its grants were made with. */
  openSession: () => ReturnType<typeof openRestrictedDaemonSession>;
  onReadiness?: ApiMachineClient['onRestrictedSessionBirthReadiness'];
  remainingStartupMs?: () => number;
  signal?: AbortSignal;
}>): Promise<RestrictedDaemonSessionGrants | Readonly<{ withheld: SessionSecretGrantWithheldV1['reason'] }>
  | MissingSessionGrants | null> {
  const { binding, token, authority, sessionId, selection, connectedSelection, teamSelection, suppliedSecretNames, chosenSkills, signal } = input;
  const { custodianAccountId, machineId, installationId, serverIdentityId: homeId } = binding;
  const startEnvironment = { kind: 'startEnvironment' as const };
  const startSkills = { kind: 'startSkills' as const };
  const startProject = { kind: 'startProject' as const };
  const requesterSignIn = { kind: 'requesterSignIn' as const };
  const bringsSkills = chosenSkills.some(skill => skill.digest !== undefined);
  const purposePicks = teamSelection.filter((entry): entry is TeamPurposeSelection => entry.pick.slot.kind === 'connected_service_purpose');
  const teamModel = teamSelection.find((entry): entry is TeamModelSelection => entry.pick.slot.kind === 'provider_model');
  const credentials = [...[...selection, ...connectedSelection].map(({ credential }) => credential),
    ...teamSelection.flatMap(({ direct }) => direct ? [direct.credential] : []),
    ...(suppliedSecretNames.length > 0 ? [startEnvironment] : []), ...(bringsSkills ? [startSkills] : []),
    ...(input.bringsProject ? [startProject] : []), ...(input.bringsSignIn ? [requesterSignIn] : [])];
  // A secret that something else in the Session uses too isn't optional.
  const required = new Set(selection.flatMap(({ name, credential }) => input.optionalSecretNames?.includes(name) ? [] : [credential.resourceId]));
  const optional = selection.flatMap(({ credential }) => required.has(credential.resourceId) ? [] : [credential]);
  const readSelectedGrants = (grants: ReadonlyMap<string, MachineSessionSecretGrantContentV1>): RestrictedDaemonSessionGrants | null => {
    const open = (credential: (typeof credentials)[number]) =>
      grants.get(machineSecretGrantSubjectKey({ v: 1, kind: 'session', sessionId, machineId, installationId, credential }));
    const environment: Record<string, string> = {};
    for (const { name, credential } of selection) {
      const content = open(credential);
      if (!content && optional.includes(credential)) continue;
      if (content?.kind !== 'savedSecret') return null;
      environment[name] = content.value;
    }
    if (suppliedSecretNames.length > 0) {
      const content = open(startEnvironment);
      if (content?.kind !== 'startEnvironment') return null;
      for (const name of suppliedSecretNames) {
        const value = content.values[name];
        if (value === undefined) return null;
        environment[name] = value;
      }
    }
    const connectedServices = new Map<string, RestrictedDaemonSessionConnectedServiceGrant>();
    for (const { serviceId, credential } of connectedSelection) {
      const content = open(credential);
      if (content?.kind !== 'connectedService') return null;
      connectedServices.set(serviceId, Object.freeze({
        account: Object.freeze({ service: credential.service, accountId: credential.accountId }), content }));
    }
    const teamCredentials: RestrictedDaemonSessionTeamGrant[] = [];
    for (const { pick, direct } of purposePicks) {
      const content = open(direct.credential);
      if (content?.kind !== 'teamCredential') return null;
      teamCredentials.push(Object.freeze({ pick, disclosedMember: direct.use.disclosedMember, content }));
    }
    const modelMaterial = teamModel?.direct ? open(teamModel.direct.credential) : undefined;
    if (teamModel?.direct && modelMaterial?.kind !== 'teamCredential') return null;
    const skills = bringsSkills ? open(startSkills) : undefined;
    if (bringsSkills && skills?.kind !== 'startSkills') return null;
    const project = input.bringsProject ? open(startProject) : undefined;
    const broughtSignIn = input.bringsSignIn ? open(requesterSignIn) : undefined;
    return Object.freeze({ environment: Object.freeze(environment), connectedServices, teamCredentials: Object.freeze(teamCredentials),
      ...(project?.kind === 'startProject' ? { startProject: project.project } : {}),
      ...(broughtSignIn?.kind === 'requesterSignIn' ? { signIn: broughtSignIn.credentials } : {}),
      ...(teamModel ? { teamModel: { binding: teamModel.pick,
        ...(modelMaterial?.kind === 'teamCredential' ? { material: modelMaterial.payload } : {}) } } : {}),
      ...(chosenSkills.length > 0 ? { startSkills: { chosen: chosenSkills,
        contents: new Map(skills?.kind === 'startSkills' ? skills.skills.map(skill => [skill.skillId, skill]) : []) } } : {}) });
  };
  const readMissing = (missing: readonly (typeof credentials)[number][]): MissingSessionGrants | null => {
    // The person's device can bring their Project again, so the caller learns when it is all that is missing.
    if (missing.every(({ kind }) => kind === 'startProject')) return { projectMissing: true };
    if (missing.some(({ kind }) => kind === 'teamCredential')) return { teamCredentialMissing: true };
    const missingSecretNames = selection.flatMap(({ name, credential }) => missing.includes(credential) ? [name] : []);
    return missingSecretNames.length > 0 ? { missingSecretNames } : null;
  };
  // The Agent may ask for a Team model only once the Home has the member's pick. What was picked is the start's, never the Home's later answer.
  const readRecordedModel = async (grants: RestrictedDaemonSessionGrants, readSignal?: AbortSignal): Promise<RestrictedDaemonSessionGrants | null> => {
    if (!grants.teamModel) return grants;
    const { binding: picked } = grants.teamModel;
    const recorded = await input.readRecordedTeamModel?.(sessionId, readSignal);
    return recorded?.slot.kind === 'provider_model' && recorded.resourceId === picked.resourceId && recorded.deliveryMode === picked.deliveryMode
      && recorded.teamId === picked.teamId
      ? { ...grants, teamModel: { ...grants.teamModel, binding: { ...picked, expectedResourceRevision: recorded.expectedResourceRevision } } } : null;
  };
  const signIn = { scope: { v: 1 as const, homeId, machineId, installationId }, token, serverId: authority.projection.serverId };
  const confirmed = await readConfirmedRestrictedMachineInstallation(signIn)
    ?? (binding.accountEncryptionMode === 'plain' ? await readUnsignedRestrictedMachineInstallation(signIn) : null);
  signal?.throwIfAborted();
  if (!confirmed || confirmed.accountId !== custodianAccountId) return null;

  // Subscribe before the first read so publication during that read is retained.
  let observed = 0;
  let published = false;
  let wake: (() => void) | undefined;
  const unsubscribe = input.onReadiness?.(sessionId, source => {
    observed += 1;
    published ||= source === 'publication';
    wake?.();
  });
  let seed: Uint8Array | undefined;
  let sessionKey: Uint8Array | undefined;
  let deadline: AbortSignal | undefined;
  let missing: MissingSessionGrants | null = null;
  try {
    seed = await readOrCreateInstallationXWingSeed(confirmed.installation);
    const budget = input.remainingStartupMs?.() ?? 0;
    const canAwaitPublication = Boolean(unsubscribe && budget > 0);
    deadline = canAwaitPublication ? AbortSignal.timeout(budget) : undefined;
    const readSignal = deadline && signal ? AbortSignal.any([deadline, signal]) : deadline ?? signal;
    for (;;) {
      const reading = observed;
      const publicationBeforeRead = published;
      if (readSignal?.aborted) return missing;
      const grants = await readInstalledRestrictedSessionGrants({ sessionId, binding,
        serverUrl: authority.projection.serverHttpBaseUrl, installationPrivateKey: confirmed.installation.privateKey,
        installationXWingSeed: seed, credentials, optional,
        readSessionCipher: async () => {
          if (binding.accountEncryptionMode === 'plain') return null;
          const session = await input.openSession();
          if (session?.material.mode !== 'e2ee') return undefined;
          sessionKey?.fill(0);
          sessionKey = session.material.dataEncryptionKey;
          return createSessionDataKeyCipher(sessionKey);
        },
        authorizeRequest: request => authority.authorizeRequest(request, readSignal), signal: readSignal,
      });
      if (grants && 'withheld' in grants) return grants;
      missing = grants && 'missing' in grants ? readMissing(grants.missing) : null;
      const opened = grants && !('missing' in grants) ? readSelectedGrants(grants) : null;
      const selected = opened && await readRecordedModel(opened, readSignal);
      if (opened?.teamModel && !selected) missing = { teamCredentialMissing: true };
      if (selected || publicationBeforeRead || !canAwaitPublication) return selected ?? missing;
      if (observed !== reading) continue;
      await new Promise<void>(resolve => {
        const resume = () => {
          readSignal?.removeEventListener('abort', resume);
          wake = undefined;
          resolve();
        };
        wake = resume;
        readSignal?.addEventListener('abort', resume, { once: true });
        if (readSignal?.aborted) resume();
      });
    }
  } catch (error) {
    signal?.throwIfAborted();
    if (isPluginError(error) && error.code === 'server_unreachable') throw error;
    return deadline?.aborted ? missing : null;
  } finally {
    seed?.fill(0);
    sessionKey?.fill(0);
    unsubscribe?.();
  }
}
