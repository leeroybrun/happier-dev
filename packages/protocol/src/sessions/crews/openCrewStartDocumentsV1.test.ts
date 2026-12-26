import { expect, it } from 'vitest';

import { LaunchProfileV2Schema, SESSION_PRESET_BODY_VERSION } from '../../profiles/v2/schema.js';
import { roleInstructionsFromTextV1 } from '../../prompts/roles/roleInstructionsV1.js';
import type { ResolvedRoleV1 } from '../../prompts/roles/rolesV1.js';
import { CrewArtifactV1Schema } from './crewArtifactV1.js';
import { openCrewStartDocumentsV1 } from './openCrewStartDocumentsV1.js';

it('opens an assigned Session row as a Run using only the Crew lead’s retained facts', async () => {
  const member = { rowId: 'check', label: 'Checker', as: 'session' as const,
    job: 'Read the release diff', instructions: 'Report the changed files' };
  const parent = { sessionId: 'lead', crew: { source: { kind: 'session_edit' as const, sessionId: 'lead' },
    rows: [
      member,
      { ...member, rowId: 'with-preset', setup: { kind: 'preset' as const, presetId: 'saved', presetName: 'Saved' } },
      { ...member, rowId: 'with-role', roleId: 'saved-role' },
    ] } };
  const openAccountDocument = async (): Promise<never> => { throw new Error('Account document read'); };
  const open = (crewRowId: string) => openCrewStartDocumentsV1({
    kind: 'subagent', crewRowId, parent, retainedSessionOnly: true,
  }, { roles: {}, openCrew: openAccountDocument, openRole: openAccountDocument, openPreset: openAccountDocument });

  await expect(open('check')).resolves.toMatchObject({ ok: true, startedCrewRow: {
    rowId: 'check', title: 'Checker', job: member.job, instructions: member.instructions,
  } });
  await expect(open('missing')).resolves.toMatchObject({ ok: false, errorCode: 'crew_row_unavailable' });
  await expect(open('with-preset')).resolves.toMatchObject({ ok: false, errorCode: 'target_unavailable',
    details: { reason: 'profile_unavailable', presetId: 'saved' } });
  await expect(open('with-role')).resolves.toMatchObject({ ok: false, errorCode: 'role_target_unavailable',
    details: { roleId: 'saved-role' } });
});

it.each(['direct', 'nested'] as const)('opens independent requester documents together for a %s Crew start', async kind => {
  const role = (roleId: string): ResolvedRoleV1 => ({
    roleId, name: roleId, instructions: roleInstructionsFromTextV1('Review the change.'),
    engine: { agentTargetKey: 'agent:happier.agent.codex/codex' }, runsAs: { kind: 'session' },
    workspaceWrites: 'allow', secondOpinion: 'off', enabled: true,
  });
  const crew = CrewArtifactV1Schema.parse({ name: 'Delivery',
    lead: { rowId: 'lead', roleId: 'reviewer', as: 'session', job: 'Lead review',
      setup: { kind: 'preset', presetId: 'review-preset', presetName: 'Review' } },
    members: [{ rowId: 'check-tests', label: 'Tester', as: 'subagent', job: 'Verify tests' }],
    needs: { software: [], connectedAccounts: [], mcpServers: [{
      key: 'checks', name: 'Checks', requirement: 'required', purpose: 'Read checks', skipConsequence: 'Check locally',
      definition: { name: 'checks', transport: 'stdio', stdio: { command: { kind: 'literal', value: 'checks' }, args: [] },
        env: {}, inputs: [] },
    }] },
  });
  const events: string[] = [];
  const read = async <T>(name: string, value: T): Promise<T> => {
    events.push('open ' + name);
    await Promise.resolve();
    events.push('settled ' + name);
    return value;
  };

  const result = await openCrewStartDocumentsV1(kind === 'direct' ? { kind: 'session', crewId: 'delivery' } : {
    kind: 'session', crewRowId: 'assigned', parent: { sessionId: 'parent',
      crew: { source: { kind: 'session_edit', sessionId: 'parent' }, rows: [{
        rowId: 'assigned', roleId: 'assignment-role', as: 'session', job: 'Review delivery',
        setup: { kind: 'crew', crewId: 'delivery', crewName: 'Delivery' },
      }] },
    },
  }, {
    roles: {},
    openCrew: id => read(id, { ok: true, crew, revision: { headerVersion: 2, bodyVersion: 3 } }),
    openRole: id => read(id, { ok: true, role: role(id) }),
    readRecipientChoices: id => read(id + ' choices', { software: [], mcpServers: [{ key: 'checks', serverId: 'recipient-checks' }] }),
    openPreset: id => read(id, { ok: true, preset: LaunchProfileV2Schema.parse({
      v: SESSION_PRESET_BODY_VERSION, id, name: 'Review', createdAt: 1, updatedAt: 1, toolCalls: 'hidden',
    }) }),
  });

  expect(result).toMatchObject({
    ok: true, role: { roleId: 'reviewer' }, rowPreset: { id: 'review-preset' },
    row: { capabilitySelection: { mcp: { forceIncludeServerIds: ['recipient-checks'] } } },
    crew: { rows: crew.members }, startedCrewRow: { rowId: kind === 'direct' ? 'lead' : 'assigned' },
  });
  const opened = events.filter(event => event.startsWith('open '));
  expect(opened.sort()).toEqual([
    ...(kind === 'nested' ? ['open assignment-role'] : []),
    'open delivery', 'open delivery choices', 'open review-preset', 'open reviewer',
  ]);
  if (kind === 'nested') expect(events.indexOf('open delivery')).toBeLessThan(events.indexOf('settled assignment-role'));
  for (const name of ['delivery choices', 'review-preset']) {
    expect(events.indexOf('open ' + name), events.join(', ')).toBeLessThan(events.indexOf('settled reviewer'));
  }
});

it('names each member by its Role, reading only the Roles this start has not opened', async () => {
  const opened: string[] = [];
  const result = await openCrewStartDocumentsV1({ kind: 'session', crewId: 'delivery' }, {
    roles: {},
    openCrew: async () => ({ ok: true, revision: { headerVersion: 1, bodyVersion: 1 }, crew: CrewArtifactV1Schema.parse({ name: 'Delivery',
      lead: { rowId: 'lead', as: 'session', roleId: 'orchestrator', job: '' },
      members: [
        { rowId: 'builds', as: 'session', roleId: 'builder', job: '' },
        { rowId: 'checks', as: 'session', roleId: 'role-of-mine', job: '' },
        { rowId: 'checks-again', as: 'subagent', roleId: 'role-of-mine', label: 'Second check', job: '' },
        { rowId: 'gone', as: 'subagent', roleId: 'deleted-role', job: '' },
      ] }) }),
    openRole: async roleId => {
      opened.push(roleId);
      return roleId === 'deleted-role' ? { ok: false, errorCode: 'role_not_found', error: 'role_not_found' }
        : { ok: true, role: { roleId, name: roleId === 'role-of-mine' ? 'Release checker' : 'Orchestrator', enabled: true,
          instructions: roleInstructionsFromTextV1('Check.'), runsAs: { kind: 'session' }, workspaceWrites: 'allow', secondOpinion: 'off' } };
    },
    openPreset: async () => { throw new Error('No row uses a Preset'); },
  });
  if (!result.ok) throw new Error(result.errorCode);
  expect(result.crew?.rows.map(row => [row.rowId, row.title])).toEqual([
    ['builds', 'Builder'], ['checks', 'Release checker'], ['checks-again', 'Release checker'], ['gone', undefined],
  ]);
  expect(opened.sort()).toEqual(['deleted-role', 'orchestrator', 'role-of-mine']);
});

it('says that it is the lead’s Role that is gone when the crew can’t start', async () => {
  const roleLeftOut = { roleId: 'deleted-role', name: 'Lead', reason: 'provider_connection' } as const;
  const result = await openCrewStartDocumentsV1({ kind: 'session', crewId: 'delivery' }, {
    roles: {},
    openCrew: async () => ({ ok: true, revision: { headerVersion: 1, bodyVersion: 1 }, crew: CrewArtifactV1Schema.parse({ name: 'Delivery',
      lead: { rowId: 'lead', as: 'session', roleId: 'deleted-role', job: '' }, members: [] }) }),
    openRole: async roleId => ({ ok: false, errorCode: 'role_target_unavailable', error: 'role_target_unavailable', details: { roleId, roleLeftOut } }),
    openPreset: async () => { throw new Error('No row uses a Preset'); },
  });
  expect(result).toMatchObject({ ok: false, errorCode: 'role_target_unavailable', details: { roleId: 'deleted-role', crewId: 'delivery', roleLeftOut } });
});
