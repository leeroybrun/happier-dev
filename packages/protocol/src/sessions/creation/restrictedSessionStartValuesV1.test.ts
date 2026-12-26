import { describe, expect, it, vi } from 'vitest';
import { formatSharedSavedSecretRefV1 } from '../../account/settings/savedSecretReferenceV1.js';
import { AcpCatalogRecordV1Schema } from '../../acp/catalog/catalogSchemasV1.js';
import type { ConnectedServiceBindingsV2 } from '../../connect/connectedServiceBindings.js';
import { McpServersSettingsV1Schema } from '../../mcp/servers/settingsV1.js';
import type { AiLaunchProfile } from '../../profiles/read.js';
import { LaunchProfileV2Schema, SESSION_PRESET_BODY_VERSION } from '../../profiles/v2/schema.js';
import type { SkillRuleV1 } from '../../reach/reachRuleV1.js';
import { FIRST_PARTY_SKILLS_V1 } from '../../prompts/library/skills/firstPartySkillsV1.js';
import type { PromptStackEntryV1 } from '../../prompts/library/promptStacksV1.js';
import type { PreparedStartProjectV1 } from '../../projects/projectRequestRowsV1.js';
import { PROJECT_SETUP_REVIEW_UNAVAILABLE_V1 } from '../../projects/projectSetupV1.js';
import type { ScmGitIdentity } from '../../scm/gitIdentity.js';
import type { RestrictedStartProjectFolderV1, RestrictedStartProjectPromptsV1 } from './restrictedStartPromptsV1.js';
import { resolvePromptStackSystemAppendBlocksV1 } from '../../prompts/library/resolvePromptStackSystemAppendBlocksV1.js';
import { createProviderErrorV1 } from '../../providers/errors.js';
import { prepareRestrictedSessionStartV1, ReadableRestrictedSessionStartValuesV1Schema, readStartSkillArtifactV1, RestrictedSessionStartValuesV1Schema } from './restrictedSessionStartValuesV1.js';

const shared = formatSharedSavedSecretRefV1('resource-1');
const agentTarget = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.custom-acp', localId: 'custom-acp' }, definitionId: 'my-agent' };

const agentEntry = (env: Record<string, unknown> = {}) => AcpCatalogRecordV1Schema.parse({ v: 1, definitions: [{
  id: 'my-agent', name: 'my-agent', title: 'My Agent', launch: { kind: 'command', command: 'my-agent' }, env,
  createdAt: 1, updatedAt: 1,
}] }).definitions[0]!;
const profile = (fields: Record<string, unknown> = {}, source: Partial<AiLaunchProfile> = {}): AiLaunchProfile => ({
  ...LaunchProfileV2Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id: 'profile-1', name: 'Work', createdAt: 1, updatedAt: 1, ...fields }), ...source });

const noSkills = { machineId: 'other-machine', readProjectKey: async () => null, isFeatureEnabled: () => true,
  rules: FIRST_PARTY_SKILLS_V1.map(({ skillId }): SkillRuleV1 => ({ id: skillId, skillId, target: { t: 'allMachines' }, enabled: false, createdAt: 1, updatedAt: 1 })) };

const noProject: PreparedStartProjectV1 = { project: { rows: { workspaceRefs: [] } }, missingSecrets: [] };
const folder = { kind: 'path' as const, path: '/work/app' };
const folderRow = { id: 'app', serverId: 'home', machineId: 'other-machine', rootPath: '/work/app', projectKey: 'app', createdAtMs: 1 };
const ownProject: PreparedStartProjectV1['project'] = { rows: { workspaceRefs: [folderRow], setups: [{
  key: { kind: 'project-organization', serverId: 'home', projectKey: 'app' }, value: {} }] }, secrets: { PROJECT_TOKEN: 'project-value' } };

type StartInput = Parameters<typeof prepareRestrictedSessionStartV1>[0];

function prepare(input: Readonly<{
  agent?: ReturnType<typeof agentEntry> | null; profile?: AiLaunchProfile | null; revision?: number | null; poolAccount?: string; signInDefault?: ConnectedServiceBindingsV2;
  /** Left out: a person without Skills, who also turned Happier's own off. Null: the rules can't be read. */
  skillRules?: Awaited<ReturnType<Parameters<typeof prepareRestrictedSessionStartV1>[0]['readSkillRules']>>;
  skillArtifacts?: Readonly<Record<string, Readonly<{ header: unknown; body?: unknown }>>>;
  /** A saved secret that belongs to somebody else. */
  sharedWithMe?: string;
  /** Null: the list can't be read. */
  gitIdentity?: ScmGitIdentity | null;
  /** The person's own Project in the start's folder, or why it can't be read. */
  startProject?: PreparedStartProjectV1 | Error;
  /** The prompts of the Project in the start's folder. Null: the Team's Project can't be read. */
  projectPrompts?: RestrictedStartProjectPromptsV1 | null;
  accountPrompts?: readonly PromptStackEntryV1[] | null; promptTexts?: Readonly<Record<string, string>>; promptReadFails?: boolean;
  spawnInput?: Partial<StartInput['spawnInput']>;
  toolServers?: StartInput['toolServers'];
  readApprovalProfile?: (id: string) => Promise<{ id: string; name: string; unlistedDefault: 'off' } | null>;
}>) {
  const reads = { readAgentDefinition: vi.fn(async () => input.agent ?? null), readLaunchProfile: vi.fn(async () => input.profile ?? null),
    readSavedSecretRevisions: vi.fn(async (resourceIds: readonly string[]) => {
      const revision = input.revision === undefined ? 4 : input.revision;
      return new Map(revision === null ? [] : resourceIds.map(resourceId => [resourceId, revision]));
    }),
    readSavedSecretValues: vi.fn(async (refs: readonly string[]) => new Map(input.revision === null ? []
      : refs.map(ref => [ref, { value: `value-of-${ref}`, sendable: ref !== input.sharedWithMe }]))),
    readAgentSignInDefault: vi.fn(async (): Promise<ConnectedServiceBindingsV2 | null> => input.signInDefault ?? null),
    readPoolAccount: vi.fn(async () => input.poolAccount ?? null),
    readSkillRules: vi.fn(async () => input.skillRules === undefined ? noSkills : input.skillRules),
    readGitIdentity: vi.fn(async () => {
      if (input.gitIdentity === null) throw new Error('offline');
      return input.gitIdentity ?? null;
    }),
    readStartProject: vi.fn(async (_directory: string): Promise<PreparedStartProjectV1> => {
      if (input.startProject instanceof Error) throw input.startProject;
      return input.startProject ?? noProject;
    }),
    readSkillArtifact: vi.fn(async (skillId: string) => input.skillArtifacts?.[skillId] ?? null),
    readAccountPrompts: vi.fn(async () => {
      if (input.accountPrompts === null) throw new Error('offline');
      return input.accountPrompts ?? [];
    }),
    readProjectPrompts: vi.fn(async (_folder: RestrictedStartProjectFolderV1): Promise<RestrictedStartProjectPromptsV1> => {
      if (input.projectPrompts === null) throw new Error('offline');
      return input.projectPrompts ?? { entries: [], designPrompt: null };
    }),
    renderPrompts: vi.fn((layers: Parameters<Parameters<typeof prepareRestrictedSessionStartV1>[0]['renderPrompts']>[0]) =>
      resolvePromptStackSystemAppendBlocksV1({ ...layers, scope: { serverId: 'home', accountId: 'guest' }, readArtifact: async ref => {
        if (input.promptReadFails) throw new Error('offline');
        const markdown = input.promptTexts?.[ref.artifactId];
        return markdown === undefined ? null : { id: ref.artifactId, revision: { headerVersion: 1, bodyVersion: 1, seq: 1 },
          header: { v: 1, kind: 'prompt_doc.v2', title: ref.artifactId }, body: JSON.stringify({ v: 1, markdown, createdAtMs: 1, updatedAtMs: 1 }) };
      } })) };
  return { reads, result: prepareRestrictedSessionStartV1({ ...reads, ...(input.readApprovalProfile ? { readApprovalProfile: input.readApprovalProfile } : {}), ...(input.toolServers ? { toolServers: input.toolServers } : {}), spawnInput: {
    ...(input.agent !== undefined ? { agentTarget } : {}), ...(input.profile !== undefined ? { profileId: 'profile-1' } : {}), ...input.spawnInput } }) };
}

describe('a saved Approval Profile selected for a start on another Machine', () => {
  it('carries only the profile selected at birth', async () => {
    const chosen = { id: 'my-approval-profile', name: 'My approvals', unlistedDefault: 'off' as const };
    const readApprovalProfile = vi.fn(async (id: string) => id === chosen.id ? chosen : null);
    const start = prepare({ spawnInput: { approvalProfileId: chosen.id }, readApprovalProfile });
    expect(await start.result).toMatchObject({ ok: true, startValues: { approvalProfile: chosen } });
    expect(readApprovalProfile.mock.calls).toEqual([[chosen.id]]);
  });
});

describe('the tool servers of a start on another person\'s Machine', () => {
  const rule = (serverId: string, target: object, fields: object = {}) =>
    ({ id: `rule-${serverId}`, serverId, enabled: true, target, createdAt: 1, updatedAt: 1, ...fields });
  const catalog = McpServersSettingsV1Schema.parse({ servers: ['everywhere', 'their-computer', 'other-computer', 'off'].map(id => ({
    id, name: `name-${id}`, transport: 'stdio', stdio: { command: 'secret-command', args: ['--private'] }, env: {}, createdAt: 1, updatedAt: 1 })),
  bindings: [rule('everywhere', { t: 'allMachines' }), rule('their-computer', { t: 'machine', machineId: 'machine-1' }),
    rule('other-computer', { t: 'machine', machineId: 'machine-2' })] });
  const start = (spawnInput: StartInput['spawnInput'] = {}, readCatalog = async (): Promise<typeof catalog | null> => catalog, agentAcceptsUserMcp = true) =>
    prepare({ spawnInput, toolServers: { canStart: true, machineId: 'machine-1', agentId: 'claude', agentAcceptsUserMcp, readCatalog } }).result;
  const names = (...ids: string[]) => ({ ok: true, startValues: { mcp: { servers: ids.map(id => ({ id, name: `name-${id}`,
    entry: catalog.servers.find(server => server.id === id) })) } } });

  it('brings exactly the servers this start would use there', async () => {
    expect(await start()).toEqual(names('everywhere', 'their-computer'));
    expect(await start({ capabilitySelection: { mcp: { managedServersEnabled: true, forceIncludeServerIds: ['off'], forceExcludeServerIds: ['everywhere'] } } }))
      .toEqual(names('their-computer', 'off'));
  });

  it('distinguishes unreadable tool servers from empty or disabled selection', async () => {
    const read = vi.fn(async () => catalog);
    expect(await start({ capabilitySelection: { mcp: { managedServersEnabled: false, forceIncludeServerIds: [], forceExcludeServerIds: [] } } }, read)).toEqual({ ok: true });
    expect(await start({}, read, false)).toEqual({ ok: true });
    expect(read).not.toHaveBeenCalled();
    expect(await start({}, async () => McpServersSettingsV1Schema.parse({ servers: [], bindings: [] }))).toEqual({ ok: true });
    const unreadable = { ok: true, startValues: { mcp: { servers: [], unreadable: true } } };
    expect(await start({}, async () => null)).toEqual(unreadable);
    expect(await start({}, async () => { throw new Error('unreachable'); })).toEqual(unreadable);
  });

  const savedSecret = (secretId: string) => ({ t: 'savedSecret' as const, secretId });
  const [first, second, someoneElses] = ['first', 'second', 'someone-elses'].map(formatSharedSavedSecretRefV1) as [string, string, string];
  const stdio = (id: string, env: object) => ({ id, name: id, transport: 'stdio', stdio: { command: 'run', args: [] }, env, createdAt: 1, updatedAt: 1 });
  const http = (id: string, remote: object) => ({ id, name: id, transport: 'http', remote: { url: 'https://tools.example.test/mcp', headers: {}, ...remote }, env: {}, createdAt: 1, updatedAt: 1 });
  const startWith = (servers: readonly object[], input: Partial<Parameters<typeof prepare>[0]> = {}, canStart = true) => prepare({ sharedWithMe: someoneElses, ...input,
    toolServers: { canStart, machineId: 'machine-1', agentId: 'claude', agentAcceptsUserMcp: true, readCatalog: async () => McpServersSettingsV1Schema.parse({ servers,
      bindings: servers.map(server => rule((server as { id: string }).id, { t: 'allMachines' })) }) } }).result;
  const brought = (result: Awaited<ReturnType<typeof startWith>>) => result.ok
    ? result.startValues?.mcp?.servers.filter(server => server.entry).map(server => server.id) : result;

  it('sends each key as a grant of the Session, and only its reference with the server', async () => {
    const result = await startWith([stdio('journal', { JOURNAL_TOKEN: savedSecret(first) }),
      http('notes', { headers: { Authorization: { t: 'template', template: 'Bearer {key}', vars: { key: savedSecret(second) } }, 'X-Team': savedSecret(first) } })]);
    expect(brought(result)).toEqual(['journal', 'notes']);
    expect(result).toMatchObject({ ok: true, secretReferenceOverlay: { v: 1, bindings: {
      HAPPIER_SESSION_TOOL_KEY_1: { ref: first, revision: 4 }, HAPPIER_SESSION_TOOL_KEY_2: { ref: second, revision: 4 } } } });
    expect(JSON.stringify(result)).not.toContain('value-of-');
  });

  it('starts without a server whose key can\'t come along, and still names it', async () => {
    const plain = { t: 'literal' as const, v: 'plain-text-key' };
    const servers = [stdio('ready', { MODE: { t: 'literal', v: 'fast' }, API_TOKEN: { t: 'literal', v: '${API_TOKEN}' } }),
      stdio('someone-elses', { TOKEN: savedSecret(someoneElses) }), stdio('personal', { TOKEN: savedSecret('personal-secret') }),
      stdio('plain-variable', { API_TOKEN: plain }), http('plain-header', { headers: { Authorization: { t: 'template', template: 'Bearer {key}', vars: { key: plain } } } }),
      http('plain-address', { urlTemplate: { t: 'template', template: 'https://tools.example.test/mcp?token={key}', vars: { key: plain } } }),
      http('plain-login', { urlTemplate: { t: 'template', template: 'https://me:{key}@tools.example.test/mcp', vars: { key: plain } } }),
      http('browser-sign-in', { auth: { kind: 'oauth' } })];
    const result = await startWith(servers);
    expect(brought(result)).toEqual(['ready']);
    expect(result.ok && result.startValues?.mcp?.servers.map(server => server.id)).toEqual(servers.map(server => server.id));
    expect(result).not.toHaveProperty('secretReferenceOverlay');
    expect(JSON.stringify(result)).not.toContain('plain-text-key');
    // A key that is gone, or stays in a vault, stops no start either.
    expect(brought(await startWith([stdio('journal', { TOKEN: savedSecret(first) })], { revision: null }))).toEqual([]);
    expect(brought(await startWith([http('address', { urlTemplate: { t: 'template', template: 'https://tools.example.test/mcp?token={key}',
      vars: { key: savedSecret(first) } } })]))).toEqual(['address']);
  });

  it('refuses start values that hold a plain-text key', () => {
    const entry = McpServersSettingsV1Schema.parse({ servers: [stdio('journal', { API_TOKEN: { t: 'literal', v: 'plain-text-key' } })] }).servers[0];
    expect(RestrictedSessionStartValuesV1Schema.safeParse({ mcp: { servers: [{ id: 'journal', name: 'journal', entry }] } }).success).toBe(false);
  });

  it('names the servers and sends no key where the Session gets no sign-in of its person', async () => {
    const servers = [stdio('clock', {}), stdio('journal', { TOKEN: savedSecret(first) })];
    const result = await startWith(servers, {}, false);
    expect(result).toEqual({ ok: true, startValues: { mcp: { servers: servers.map(({ id, name }) => ({ id, name })) } } });
    if (!result.ok) throw new Error('Named tool servers could not be prepared');
    expect(ReadableRestrictedSessionStartValuesV1Schema.safeParse(result.startValues).success).toBe(true);

    const full = await startWith([servers[0]!]);
    if (!full.ok || !full.startValues?.mcp?.servers[0]?.entry) throw new Error('Full start did not prepare a tool-server definition');
    expect(ReadableRestrictedSessionStartValuesV1Schema.safeParse(full.startValues).success).toBe(false);
  });

  it("follows the rules for the Project in the start's folder", async () => {
    const servers = [stdio('project-tool', {})];
    const inProject = (projectKey: string) => prepare({ spawnInput: { directory: folder }, startProject: { project: ownProject, missingSecrets: [] },
      toolServers: { canStart: true, machineId: 'machine-1', agentId: 'claude', agentAcceptsUserMcp: true, readCatalog: async () => McpServersSettingsV1Schema.parse({ servers,
        bindings: [rule('project-tool', { t: 'project', projectKey })] }) } }).result;
    expect(brought(await inProject('app'))).toEqual(['project-tool']);
    expect(brought(await inProject('another'))).toBeUndefined();
  });
});

describe('start values for another person\'s Machine', () => {
  it('says that Skills may be missing when the rules could not be read, also when none was chosen', async () => {
    await expect(prepare({ skillRules: null }).result).resolves.toEqual({ ok: true, startValues: { skillsIncomplete: true } });
  });

  it("brings the person's own Git name, and starts without it when it can't be read", async () => {
    const gitIdentity = { name: 'Guest Person', email: 'guest@example.test' };
    await expect(prepare({ gitIdentity }).result).resolves.toEqual({ ok: true, startValues: { gitIdentity } });
    await expect(prepare({ gitIdentity: null }).result).resolves.toEqual({ ok: true });
  });

  it('reads only the rules for Skills, the list of prompts and the Git name, and adds nothing when the start selected neither an Agent entry nor a profile', async () => {
    const { reads, result } = prepare({});
    await expect(result).resolves.toEqual({ ok: true });
    const { readSkillRules, readAccountPrompts, readGitIdentity, ...catalogReads } = reads;
    expect(readSkillRules).toHaveBeenCalledOnce();
    expect(readAccountPrompts).toHaveBeenCalledOnce();
    expect(readGitIdentity).toHaveBeenCalledOnce();
    for (const read of Object.values(catalogReads)) expect(read).not.toHaveBeenCalled();
  });

  it("brings the person's own Project in the start's folder, and its secret values only beside the start values", async () => {
    const { reads, result } = prepare({ startProject: { project: ownProject, missingSecrets: [] }, spawnInput: { directory: folder } });
    await expect(result).resolves.toEqual({ ok: true, startValues: { project: true }, startProject: ownProject });
    expect(reads.readStartProject).toHaveBeenCalledExactlyOnceWith('/work/app');
    // One they set nothing for comes too: its repository may bring setup steps of its own. A folder that is no Project of theirs brings nothing.
    const withoutSettings = { rows: { workspaceRefs: [folderRow] } };
    await expect(prepare({ startProject: { project: withoutSettings, missingSecrets: [] }, spawnInput: { directory: folder } }).result)
      .resolves.toEqual({ ok: true, startValues: { project: true }, startProject: withoutSettings });
    await expect(prepare({ spawnInput: { directory: folder } }).result).resolves.toEqual({ ok: true });
  });

  it("names the variable whose Project secret can't come along, unless the start has its own value for it", async () => {
    const startProject: PreparedStartProjectV1 = { project: ownProject, missingSecrets: [{ name: 'TEAM_TOKEN', reason: 'belongs_to_somebody_else' }] };
    await expect(prepare({ startProject, spawnInput: { directory: folder } }).result).resolves.toMatchObject({ ok: false,
      errorCode: 'saved_secret_unavailable', effectAttempted: false, details: { name: 'TEAM_TOKEN', reason: 'not_shareable' } });
    await expect(prepare({ startProject, spawnInput: { directory: folder, environmentVariables: { TEAM_TOKEN: 'own' } } }).result)
      .resolves.toMatchObject({ ok: true, startProject: ownProject });
  });

  it("starts nothing when the person's Project can't be read", async () => {
    await expect(prepare({ startProject: new Error('offline'), spawnInput: { directory: folder } }).result).resolves.toMatchObject({
      ok: false, errorCode: 'project_account_rows_unavailable', effectAttempted: false });
    await expect(prepare({ startProject: Object.assign(new Error('closed'), { code: PROJECT_SETUP_REVIEW_UNAVAILABLE_V1 }),
      spawnInput: { directory: folder } }).result).resolves.toMatchObject({
      ok: false, errorCode: PROJECT_SETUP_REVIEW_UNAVAILABLE_V1, effectAttempted: false });
  });

  const prompt = (id: string, artifactId: string, required = false): PromptStackEntryV1 =>
    ({ id, ref: { kind: 'doc', artifactId }, enabled: true, placement: 'system_append', ...(required ? { required } : {}) });
  it("brings the person's own prompts and this Session's instructions as text", async () => {
    await expect(prepare({ accountPrompts: [prompt('always', 'style'), prompt('old', 'deleted')], promptTexts: { style: 'Answer briefly.', task: 'Fix the login.' },
      spawnInput: { promptStack: [prompt('session.instructions', 'task', true)] } }).result).resolves.toEqual({ ok: true,
      startValues: { prompts: { inheritedBlocks: ['Answer briefly.'], sessionBlocks: ['Fix the login.'], incomplete: true } } });
  });

  it("puts the Project's prompts after the person's own, and its design system after this Session's instructions", async () => {
    const start = (projectPrompts: RestrictedStartProjectPromptsV1 | null) => prepare({ projectPrompts, startProject: { project: ownProject, missingSecrets: [] },
      accountPrompts: [prompt('always', 'style')], promptTexts: { style: 'Answer briefly.', handbook: 'Ship behind a flag.', task: 'Fix the login.' },
      spawnInput: { directory: folder, promptStack: [prompt('session.instructions', 'task', true)] } });
    const { reads, result } = start({ entries: [prompt('handbook', 'handbook')], designPrompt: 'Buttons are square.' });
    await expect(result).resolves.toMatchObject({ ok: true, startValues: { prompts: {
      inheritedBlocks: ['Answer briefly.', 'Ship behind a flag.'], sessionBlocks: ['Fix the login.', 'Buttons are square.'] } } });
    expect(reads.readProjectPrompts).toHaveBeenCalledExactlyOnceWith({ machineId: 'other-machine', path: '/work/app' });
    await expect(start(null).result).resolves.toMatchObject({ ok: true, startValues: { prompts: {
      inheritedBlocks: ['Answer briefly.'], sessionBlocks: ['Fix the login.'], incomplete: true } } });
    await expect(start({ entries: [prompt('handbook', 'gone', true)], designPrompt: null }).result).resolves.toMatchObject({ ok: false, effectAttempted: false });
  });

  it('says so when the list of prompts could not be read, and starts nothing when a chosen prompt could not', async () => {
    await expect(prepare({ accountPrompts: null }).result).resolves.toEqual({ ok: true,
      startValues: { prompts: { inheritedBlocks: [], sessionBlocks: [], incomplete: true } } });
    await expect(prepare({ accountPrompts: [prompt('always', 'style')], promptReadFails: true }).result).resolves.toMatchObject({
      ok: false, errorCode: 'preparation_pending', effectAttempted: false });
  });

  it('sends the selected entry and profile body, and turns their default secrets into grants', async () => {
    const { result } = prepare({
      agent: agentEntry({ MODE: { t: 'literal', v: 'fast' }, AGENT_TOKEN: { t: 'savedSecret', secretId: shared } }),
      profile: profile({ extraEnvironmentVariables: [{ name: 'REGION', value: 'eu' }, { name: 'PROFILE_TOKEN', value: '${PROFILE_TOKEN}' }],
        envVarRequirements: [{ name: 'PROFILE_TOKEN' }] },
      { secretBindings: { PROFILE_TOKEN: shared }, artifactId: 'artifact-1', enabled: true, shared: true, profileRecordRevision: 3 }),
    });
    const prepared = await result;
    expect(prepared).toEqual({ ok: true,
      startValues: { agent: agentEntry({ MODE: { t: 'literal', v: 'fast' } }),
        launchProfile: profile({ extraEnvironmentVariables: [{ name: 'REGION', value: 'eu' }, { name: 'PROFILE_TOKEN', value: '${PROFILE_TOKEN}' }],
          envVarRequirements: [{ name: 'PROFILE_TOKEN' }] }) },
      secretReferenceOverlay: { v: 1, bindings: { AGENT_TOKEN: { ref: shared, revision: 4 }, PROFILE_TOKEN: { ref: shared, revision: 4 } } } });
    expect(JSON.stringify(prepared.ok && prepared.startValues)).not.toContain(shared);
  });

  it("names the person's default account for the Agent where the start names no sign-in of its own", async () => {
    const service = 'happier.agent.claude/claude-subscription';
    const single = { source: 'connected' as const, selection: 'profile' as const, profileId: 'own-account' };
    const signInDefault = (binding: ConnectedServiceBindingsV2['bindingsByServiceId'][string]) => ({ v: 2 as const,
      bindingsByServiceId: { [service]: binding, 'happier.agent.claude/anthropic': { source: 'native' as const } } });
    const claude = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
    const named = { ok: true, connectedServices: { v: 2, bindingsByServiceId: { [service]: single } } };
    const started = prepare({ signInDefault: signInDefault(single), spawnInput: { agentTarget: claude } });
    await expect(started.result).resolves.toEqual(named);
    expect(started.reads.readAgentSignInDefault).toHaveBeenCalledExactlyOnceWith(claude, 'local');
    const inCloud = prepare({ signInDefault: signInDefault(single), spawnInput: { agentTarget: claude, configuration: {
      mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 }, permissionIntent: { value: null, updatedAtMs: 0 }, options: {},
      providerEnvironment: { selection: { savedEnvironmentId: 'environment' } } } } });
    await expect(inCloud.result).resolves.toMatchObject(named);
    expect(inCloud.reads.readAgentSignInDefault).toHaveBeenCalledExactlyOnceWith(claude, 'cloud');
    // A Pool goes as the account it uses now, as when the person names it.
    await expect(prepare({ signInDefault: signInDefault({ source: 'connected', selection: 'group', groupId: 'pool' }), poolAccount: 'own-account',
      spawnInput: { agentTarget: claude } }).result).resolves.toEqual(named);

    // A Team's account is the Team's to lend, so it stays behind.
    await expect(prepare({ signInDefault: signInDefault({ source: 'team_resource', resourceId: 'team-account', deliveryMode: 'brokered' }),
      spawnInput: { agentTarget: claude } }).result).resolves.toEqual({ ok: true });

    // What the person picked for this start stands, also when that is no account.
    for (const connectedServices of [null, { v: 2 as const, bindingsByServiceId: { [service]: { source: 'native' as const } } }]) {
      const picked = prepare({ signInDefault: signInDefault(single), spawnInput: { agentTarget: claude, connectedServices } });
      await expect(picked.result).resolves.toEqual({ ok: true });
      expect(picked.reads.readAgentSignInDefault).not.toHaveBeenCalled();
    }
    // A Team's model is the Agent's sign-in, as a picked Provider is.
    const teamModel = prepare({ signInDefault: signInDefault(single), spawnInput: { agentTarget: claude, teamCredentialBindings: [{
      slot: { kind: 'provider_model' }, teamId: 'team', resourceId: 'team-models', expectedResourceRevision: 2, deliveryMode: 'brokered' }] } });
    await expect(teamModel.result).resolves.toEqual({ ok: true });
    expect(teamModel.reads.readAgentSignInDefault).not.toHaveBeenCalled();
  });

  it("sends the Preset of the start's Crew row, over one the start only inherited", async () => {
    const readLaunchProfile = vi.fn(async () => profile({ extraEnvironmentVariables: [{ name: 'REGION', value: 'eu' }] }));
    const prepared = await prepareRestrictedSessionStartV1({ spawnInput: { profileId: 'lead-profile' },
      admittedPreset: { presetId: 'profile-1', requirements: [], bindings: {} },
      readAgentDefinition: async () => null, readLaunchProfile, readSavedSecretRevisions: async () => new Map(), readStartProject: async () => noProject,
      readSavedSecretValues: async () => new Map(), readAgentSignInDefault: async () => null, readGitIdentity: async () => null, readPoolAccount: async () => null, readSkillArtifact: async () => null, readSkillRules: async () => null, readAccountPrompts: async () => [], readProjectPrompts: async () => ({ entries: [], designPrompt: null }), renderPrompts: async () => ({ blocks: [], admittedEntries: [] }) });
    expect(readLaunchProfile).toHaveBeenCalledExactlyOnceWith('profile-1');
    expect(prepared).toMatchObject({ ok: true, startValues: { launchProfile: { id: 'profile-1' } } });
  });

  it('reads the union of Profile and Agent defaults once and reports a withdrawn Agent default', async () => {
    const agentOnly = formatSharedSavedSecretRefV1('agent-only');
    const readSavedSecretRevisions = vi.fn(async (_resourceIds: readonly string[]) => new Map([['resource-1', 4]]));
    const prepared = await prepareRestrictedSessionStartV1({
      spawnInput: { profileId: 'profile-1', agentTarget },
      readLaunchProfile: async () => profile({ envVarRequirements: [{ name: 'PROFILE_TOKEN' }] },
        { secretBindings: { PROFILE_TOKEN: shared } }),
      readAgentDefinition: async () => agentEntry({
        SAME_RESOURCE: { t: 'savedSecret', secretId: shared },
        AGENT_TOKEN: { t: 'savedSecret', secretId: agentOnly },
      }),
      readSavedSecretRevisions, readStartProject: async () => noProject,
      readSavedSecretValues: async () => new Map(), readAgentSignInDefault: async () => null, readGitIdentity: async () => null, readPoolAccount: async () => null, readSkillArtifact: async () => null, readSkillRules: async () => null, readAccountPrompts: async () => [], readProjectPrompts: async () => ({ entries: [], designPrompt: null }), renderPrompts: async () => ({ blocks: [], admittedEntries: [] }),
    });
    expect(prepared).toMatchObject({ ok: false, errorCode: 'saved_secret_unavailable',
      effectAttempted: false, details: { name: 'AGENT_TOKEN', reason: 'unavailable' } });
    expect(readSavedSecretRevisions).toHaveBeenCalledExactlyOnceWith(['resource-1', 'agent-only']);
  });

  it('keeps the secret the person picked for this start over the default', async () => {
    const picked = { ref: formatSharedSavedSecretRefV1('picked'), revision: 9 };
    const { reads, result } = prepare({ profile: profile({ envVarRequirements: [{ name: 'PROFILE_TOKEN' }] }, { secretBindings: { PROFILE_TOKEN: shared } }),
      spawnInput: { secretReferenceOverlay: { v: 1, bindings: { PROFILE_TOKEN: picked } } } });
    await expect(result).resolves.toMatchObject({ ok: true, secretReferenceOverlay: { bindings: { PROFILE_TOKEN: picked } } });
    expect(reads.readSavedSecretRevisions).not.toHaveBeenCalled();
  });

  it.each([
    { refused: 'a deleted secret', name: 'AGENT_TOKEN', reason: 'unavailable', input: { revision: null, agent: agentEntry({ AGENT_TOKEN: { t: 'savedSecret', secretId: shared } }) } },
    { refused: 'a deleted secret inside a longer value', name: 'AGENT_HEADER', reason: 'unavailable', input: { revision: null, agent: agentEntry({ AGENT_HEADER: { t: 'template', template: 'Bearer {token}', vars: { token: { t: 'savedSecret', secretId: shared } } } }) } },
    { refused: "somebody else's secret inside a longer value", name: 'AGENT_HEADER', reason: 'not_shareable', input: { sharedWithMe: shared, agent: agentEntry({ AGENT_HEADER: { t: 'template', template: 'Bearer {token}', vars: { token: { t: 'savedSecret', secretId: shared } } } }) } },
    { refused: 'a personal secret picked for the start', name: 'MY_TOKEN', reason: 'not_shareable', input: { spawnInput: { secretReferenceOverlay: { v: 1 as const, bindings: { MY_TOKEN: { ref: 'personal-1' } } } } } },
    { refused: 'a required secret nobody selected', name: 'PROFILE_TOKEN', reason: 'missing', input: { profile: profile({ envVarRequirements: [{ name: 'PROFILE_TOKEN' }] }) } },
  ])('names the variable when it refuses $refused', async ({ name, reason, input }) => {
    const refusal = await prepare(input).result;
    expect(refusal).toMatchObject({ ok: false, errorCode: 'saved_secret_unavailable', effectAttempted: false, details: { name, reason } });
  });

  it.each([
    { sent: 'a secret inside a longer value', name: 'AGENT_HEADER', value: `Bearer value-of-${shared}`,
      input: { agent: agentEntry({ AGENT_HEADER: { t: 'template', template: 'Bearer {token}', vars: { token: { t: 'savedSecret', secretId: shared } } } }) } },
    { sent: 'a secret typed into the Agent entry', name: 'AGENT_API_KEY', value: 'sk-typed', input: { agent: agentEntry({ AGENT_API_KEY: { t: 'literal', v: 'sk-typed' } }) } },
    { sent: 'a marked secret typed into the profile', name: 'PLAIN_NAME', value: 'sk-typed', input: { profile: profile({ extraEnvironmentVariables: [{ name: 'PLAIN_NAME', value: 'sk-typed', isSecret: true }] }) } },
    { sent: 'an unmarked secret typed into the profile', name: 'MY_API_KEY', value: 'sk-typed', input: { profile: profile({ extraEnvironmentVariables: [{ name: 'MY_API_KEY', value: 'sk-typed' }] }) } },
  ])('hands over $sent apart from the start values, which only name it', async ({ name, value, input }) => {
    const prepared = await prepare(input).result;
    if (!prepared.ok) throw new Error(JSON.stringify(prepared));
    const { secretEnvironment, ...published } = prepared;
    expect(secretEnvironment).toEqual({ [name]: value });
    expect(published.startValues?.secretEnvironmentNames).toEqual([name]);
    expect(published.secretReferenceOverlay).toBeUndefined();
    expect(JSON.stringify(published)).not.toMatch(/sk-typed|value-of-/u);
  });

  it('keeps what the start itself sets over a secret typed into the profile', async () => {
    const picked = { ref: shared, revision: 9 };
    const prepared = await prepare({ profile: profile({ extraEnvironmentVariables: [
      { name: 'PICKED_TOKEN', value: 'sk-typed' }, { name: 'SET_TOKEN', value: 'sk-typed' }] }),
      spawnInput: { secretReferenceOverlay: { v: 1, bindings: { PICKED_TOKEN: picked } }, environmentVariables: { SET_TOKEN: 'set' } } }).result;
    expect(prepared).toMatchObject({ ok: true, secretReferenceOverlay: { bindings: { PICKED_TOKEN: picked } } });
    expect(prepared.ok && prepared.secretEnvironment).toBeUndefined();
    expect(JSON.stringify(prepared)).not.toContain('sk-typed');
  });

  it('starts with the account the picked Pool uses now, and refuses a Pool without one', async () => {
    const serviceId = 'happier.agent.claude/anthropic';
    const pool = { source: 'connected' as const, selection: 'group' as const, groupId: 'work-pool' };
    const connectedServices = { v: 2 as const, bindingsByServiceId: { [serviceId]: pool } };
    const { reads, result } = prepare({ poolAccount: 'account-2', spawnInput: { connectedServices } });
    await expect(result).resolves.toEqual({ ok: true, connectedServices: { v: 2,
      bindingsByServiceId: { [serviceId]: { source: 'connected', selection: 'profile', profileId: 'account-2' } } } });
    expect(reads.readPoolAccount).toHaveBeenCalledExactlyOnceWith({ service: { pluginId: 'happier.agent.claude', localId: 'anthropic' }, groupId: 'work-pool' });
    await expect(prepare({ spawnInput: { connectedServices } }).result).resolves.toMatchObject({ ok: false,
      errorCode: 'connected_account_not_lendable', effectAttempted: false });
  });

  it('sends a value the person marked as not secret', async () => {
    const launchProfile = profile({ extraEnvironmentVariables: [{ name: 'KEYBOARD', value: 'azerty', isSecret: false }] });
    await expect(prepare({ profile: launchProfile }).result).resolves.toEqual({ ok: true, startValues: { launchProfile } });
  });

  it.each([
    { source: { skillSeeds: ['skill-1'] }, missing: 'skills' },
    { source: { promptStack: [{ id: 'entry-1', ref: { kind: 'doc', artifactId: 'doc-1' }, enabled: true, placement: 'system_append' }] }, missing: 'instructions' },
  ])('refuses a profile whose library $missing would be dropped', async ({ source, missing }) => {
    const refusal = await prepare({ profile: profile({}, source as unknown as Partial<AiLaunchProfile>) }).result;
    expect(refusal).toMatchObject({ ok: false, errorCode: 'profile_launch_unavailable', details: { profileId: 'profile-1' } });
    expect(!refusal.ok && refusal.error).toContain(missing);
  });

  it('refuses an Agent entry or profile that is gone', async () => {
    await expect(prepare({ agent: null }).result).resolves.toMatchObject({ ok: false, errorCode: 'ACP_CATALOG_UNAVAILABLE' });
    await expect(prepare({ profile: null }).result).resolves.toMatchObject({ ok: false, errorCode: 'profile_launch_unavailable' });
  });

  it('names the Skills chosen for the start in the packet and brings the files of the readable ones beside it', async () => {
    const files = [{ path: 'SKILL.md', contentKind: 'utf8' as const, contentBase64: Buffer.from('---\nname: release-notes\ndescription: Writes them\n---\nPrivate steps').toString('base64') },
      { path: 'scripts/run.sh', contentKind: 'utf8' as const, contentBase64: Buffer.from('echo hi').toString('base64'), unixMode: 0o755 }];
    const { reads, result } = prepare({ skillRules: null,
      skillArtifacts: { library: { header: { v: 1, kind: 'prompt_bundle.v2', title: 'Release notes', bundleSchemaId: 'skills.skill_md_v1',
        skillLock: { provenance: { kind: 'upload', importedAt: 1 }, updatePolicy: 'manual', sourceFolderName: 'Release_Notes' } },
      body: JSON.stringify({ v: 1, createdAtMs: 1, updatedAtMs: 1, entries: files }) } },
      spawnInput: { capabilitySelection: { skills: { v: 1, forceIncludeSkillIds: ['library', 'deleted', 'happier:workflows', 'left-out'],
        forceExcludeSkillIds: ['left-out'], excludeNativeSkillNames: [] } } },
    });
    const prepared = await result;
    if (!prepared.ok) throw new Error(prepared.error);
    // A Skill of Happier itself is on that Machine already, and one that can't be read is named without a version.
    expect(prepared.startValues).toEqual({ skills: [{ skillId: 'library', name: 'release-notes', digest: expect.any(String) },
      { skillId: 'deleted', name: 'deleted' }, { skillId: 'happier:workflows', name: expect.any(String) }],
      // Their rules could not be read here, so more may be missing than the packet names.
      skillsIncomplete: true });
    expect(reads.readSkillArtifact.mock.calls).toEqual([['library'], ['deleted']]);
    expect(prepared.startSkills).toEqual([{ skillId: 'library', sourceFolderName: 'Release_Notes', files }]);
    expect(readStartSkillArtifactV1(prepared.startSkills![0]!)).toMatchObject({ header: { kind: 'prompt_bundle.v2', skillLock: { sourceFolderName: 'Release_Notes' } } });
  });

  describe('Skills the person turned on by a rule', () => {
    const machineId = 'other-machine';
    const files = (name: string) => [{ path: 'SKILL.md', contentKind: 'utf8' as const, contentBase64: Buffer.from(`---\nname: ${name}\ndescription: Useful\n---\nSteps`).toString('base64') }];
    const stored = (name: string) => ({ header: { v: 1, kind: 'prompt_bundle.v2', title: name, bundleSchemaId: 'skills.skill_md_v1',
      skillLock: { provenance: { kind: 'written' }, updatePolicy: 'manual' } }, body: JSON.stringify({ v: 1, createdAtMs: 1, updatedAtMs: 1, entries: files(name) }) });
    const rule = (skillId: string, target: SkillRuleV1['target'], fields: Partial<SkillRuleV1> = {}): SkillRuleV1 =>
      ({ id: `${skillId}:${target.t}`, skillId, target, enabled: true, createdAt: 1, updatedAt: 1, ...fields });
    const everywhere = { t: 'allMachines' as const };
    const start = (rules: readonly SkillRuleV1[], projectKey?: string | null) => prepare({
      skillRules: { rules, machineId, readProjectKey: async () => projectKey, isFeatureEnabled: featureId => featureId === 'workflows' },
      skillArtifacts: { always: stored('always'), here: stored('here'), chosen: stored('chosen'), 'in-project': stored('in-project') },
      spawnInput: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }, directory: { kind: 'path', path: '/work/app' },
        capabilitySelection: { skills: { v: 1, forceIncludeSkillIds: ['chosen'], forceExcludeSkillIds: ['taken-out', 'happier:hatch-pet'], excludeNativeSkillNames: [] } } },
    }).result.then(prepared => {
      if (!prepared.ok) throw new Error(prepared.error);
      return { named: Object.fromEntries(prepared.startValues!.skills!.map(({ digest, skillId, ...skill }) => [skillId, { ...skill, ...(digest ? { files: true } : {}) }])),
        brought: prepared.startSkills?.map(skill => skill.skillId).sort(), incomplete: prepared.startValues!.skillsIncomplete };
    });

    it('brings them like the chosen ones and names those of a plugin or of Happier itself', async () => {
      await expect(start([rule('always', everywhere), rule('here', { t: 'workspace', machineId, workspaceRoot: '/work' }), rule('in-project', { t: 'project', projectKey: 'project-1' }),
        rule('taken-out', everywhere), rule('off', everywhere, { enabled: false }), rule('elsewhere', { t: 'machine', machineId: 'own-machine' }),
        rule('for-codex', everywhere, { agentId: 'happier.agent.codex/codex' }), rule('plugin:acme.tools/lint', everywhere)], 'project-1')).resolves.toEqual({
        named: { chosen: { name: 'chosen', files: true }, always: { name: 'always', files: true, rule: true }, here: { name: 'here', files: true, rule: true },
          'in-project': { name: 'in-project', files: true, rule: true }, 'plugin:acme.tools/lint': { name: 'plugin:acme.tools/lint', rule: true },
          'happier:happier': { name: 'happier', rule: true }, 'happier:workflows': { name: 'workflows', rule: true } },
        brought: ['always', 'chosen', 'here', 'in-project'], incomplete: undefined });
    });

    it('says that more may be missing where only the other computer can tell whether a folder rule applies', async () => {
      const result = await start([rule('always', everywhere), rule('here', { t: 'workspace', machineId, workspaceRoot: '/link-to-work' })], null);
      expect(result).toMatchObject({ brought: ['always', 'chosen'], incomplete: true });
    });

    it('brings only the chosen ones while the Project of the folder is unknown and a rule names a Project', async () => {
      // The rule could turn the Skill off there, so no rule decides.
      await expect(start([rule('always', everywhere), rule('always', { t: 'project', projectKey: 'project-1' }, { enabled: false })])).resolves.toEqual({
        named: { chosen: { name: 'chosen', files: true } }, brought: ['chosen'], incomplete: true });
    });
  });

  describe('with a model of the person\'s own AI account', () => {
    const service = 'happier.agent.muse/muse-account';
    const serviceRef = { pluginId: 'happier.agent.muse', localId: 'muse-account' };
    const ref = { source: 'connected_account' as const, purpose: { consumer: { pluginId: 'happier.provider.gateway', localId: 'gateway' }, purpose: 'inference' },
      endpointTemplateId: 'default', agentTargetKey: 'agent:happier.agent.claude/claude', modelId: 'muse-1' };
    const row = { descriptor: { id: 'muse-1', name: 'Muse 1' }, credentialKind: 'token' as const };
    const start = (binding: Record<string, unknown>) => ({ modelSelection: { v: 2 as const, updatedAt: 1, ref },
      connectedServices: { v: 2 as const, bindingsByServiceId: { [service]: { source: 'connected' as const, ...binding } } } }) as
      Parameters<typeof prepareRestrictedSessionStartV1>[0]['spawnInput'];
    const ports = { readAgentDefinition: async () => null, readLaunchProfile: async () => null, readSavedSecretRevisions: async () => new Map<string, number>(),
      readSavedSecretValues: async () => new Map(), readPoolAccount: async () => null,
      readAgentSignInDefault: async () => null, readGitIdentity: async () => null, readStartProject: async () => noProject,
      readSkillArtifact: async () => null, readSkillRules: async () => noSkills, readAccountPrompts: async () => [], readProjectPrompts: async () => ({ entries: [], designPrompt: null }), renderPrompts: async () => ({ blocks: [], admittedEntries: [] }) };

    const reads = (accountId: string, credentialKind: 'token' | null = 'token') => ({
      readConnectedAccountModels: async (_ref: unknown, services: unknown) => ({ status: 'success' as const,
        groups: JSON.stringify(services).includes(`"${accountId}"`) ? [
          { connectedAccountTarget: { kind: 'account' as const, account: { service: serviceRef, accountId: 'other' } }, rows: [
            { ref: { ...ref, modelId: 'muse-0' }, descriptor: { id: 'muse-0', name: 'Muse 0' } }] },
          { connectedAccountTarget: { kind: 'account' as const, account: { service: serviceRef, accountId } }, rows: [{ ref, descriptor: row.descriptor }] },
        ] : [] }),
      readConnectedAccountKind: async (account: Readonly<{ accountId: string }>) => account.accountId === accountId ? credentialKind : undefined,
    });

    it('sends the picked model with the kind of its account', async () => {
      await expect(prepareRestrictedSessionStartV1({ ...ports, ...reads('mine'), spawnInput: start({ selection: 'profile', profileId: 'mine' }) }))
        .resolves.toEqual({ ok: true, startValues: { connectedAccountModel: row } });
    });

    it('sends the model of an account whose kind the Home never recorded without a kind', async () => {
      await expect(prepareRestrictedSessionStartV1({ ...ports, ...reads('mine', null), spawnInput: start({ selection: 'profile', profileId: 'mine' }) }))
        .resolves.toEqual({ ok: true, startValues: { connectedAccountModel: { descriptor: row.descriptor } } });
    });

    it('sends a pool as the one account it uses now', async () => {
      await expect(prepareRestrictedSessionStartV1({ ...ports, ...reads('second'), spawnInput: start({ selection: 'group', groupId: 'team-pool' }),
        readPoolAccount: async pool => pool.groupId === 'team-pool' ? 'second' : null }))
        .resolves.toEqual({ ok: true, startValues: { connectedAccountModel: row },
          connectedServices: { v: 2, bindingsByServiceId: { [service]: { source: 'connected', selection: 'profile', profileId: 'second' } } } });
    });

    it('refuses before anything starts when the model or the pool has nothing to offer now', async () => {
      const mine = start({ selection: 'profile', profileId: 'mine' });
      await expect(prepareRestrictedSessionStartV1({ ...ports, ...reads('another'), spawnInput: mine }))
        .resolves.toMatchObject({ ok: false, errorCode: 'provider_catalog_unavailable' });
      // Listed, but gone from the Account since.
      await expect(prepareRestrictedSessionStartV1({ ...ports, ...reads('mine'), readConnectedAccountKind: async () => undefined, spawnInput: mine }))
        .resolves.toMatchObject({ ok: false, errorCode: 'provider_catalog_unavailable' });
      const offline = createProviderErrorV1('machine_offline');
      await expect(prepareRestrictedSessionStartV1({ ...ports, ...reads('mine'), spawnInput: mine,
        readConnectedAccountModels: async () => ({ status: 'error', error: offline }) }))
        .resolves.toMatchObject({ ok: false, errorCode: 'machine_offline', details: offline });
      await expect(prepareRestrictedSessionStartV1({ ...ports, ...reads('mine'), spawnInput: start({ selection: 'group', groupId: 'team-pool' }) }))
        .resolves.toMatchObject({ ok: false, errorCode: 'connected_account_not_lendable' });
    });
  });

  it('opens no packet that carries a secret reference, a typed secret or catalog facts', () => {
    const accepts = (value: unknown) => RestrictedSessionStartValuesV1Schema.safeParse(value).success;
    expect(accepts({ agent: agentEntry(), launchProfile: profile() })).toBe(true);
    expect(accepts({ agent: agentEntry({ AGENT_TOKEN: { t: 'savedSecret', secretId: shared } }) })).toBe(false);
    expect(accepts({ agent: agentEntry({ AGENT_TOKEN: { t: 'literal', v: 'sk-typed' } }) })).toBe(false);
    expect(accepts({ launchProfile: profile({ extraEnvironmentVariables: [{ name: 'MY_API_KEY', value: 'sk-typed' }] }) })).toBe(false);
    expect(accepts({ secretEnvironmentNames: ['AGENT_TOKEN'] })).toBe(true);
    expect(accepts({ launchProfile: profile({}, { secretBindings: { PROFILE_TOKEN: shared } }) })).toBe(false);
  });
});
