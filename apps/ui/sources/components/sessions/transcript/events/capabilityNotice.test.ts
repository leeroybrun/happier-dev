import { describe, expect, it } from 'vitest';

import { SESSION_CAPABILITY_NOTICE_SIDECAR_KEY } from '@happier-dev/protocol/sessions/messages/sessionCapabilityNoticeV1';

import { t } from '@/text';
import { describeCapabilityNotice } from './capabilityNotice';

const SKILL_ID = '736cb1a6-6067-4fe9-bce1-cb7a33e4feaf';

function skillNotice(name: string, itemId: string) {
  return {
    type: 'message',
    [SESSION_CAPABILITY_NOTICE_SIDECAR_KEY]: {
      v: 1,
      items: [
        {
          kind: 'skill',
          name,
          itemId,
          code: 'skills_unavailable',
          detail: 'content_unreadable',
        },
      ],
    },
  };
}

it('says why a guest\'s tool server is missing on somebody else\'s computer', () => {
  const presentation = describeCapabilityNotice({ type: 'message', [SESSION_CAPABILITY_NOTICE_SIDECAR_KEY]: { v: 1,
    items: [{ kind: 'mcp_server', name: 'Journal', itemId: 'journal', code: 'session_on_others_machine' }] } });
  expect(presentation?.lines).toHaveLength(1);
  expect(presentation?.lines[0]).toContain('Journal');
  expect(presentation?.lines[0]).toContain(t('errors.sessionOnOthersMachineUnavailable'));
});

it('says how a guest\'s tool server comes back after Happier restarted there', () => {
  const presentation = describeCapabilityNotice({ type: 'message', [SESSION_CAPABILITY_NOTICE_SIDECAR_KEY]: { v: 1,
    items: [{ kind: 'mcp_server', name: 'Journal', itemId: 'journal', code: 'lent_accounts_session_restart_required' }] } });
  expect(presentation?.lines[0]).toContain('Journal');
  expect(presentation?.lines[0]).toMatch(/restarted on this computer.*send a message/i);
});

it('says how a guest\'s tool server comes back once its saved secret changed or is gone', () => {
  const presentation = describeCapabilityNotice({ type: 'message', [SESSION_CAPABILITY_NOTICE_SIDECAR_KEY]: { v: 1,
    items: [{ kind: 'mcp_server', name: 'Journal', itemId: 'journal', code: 'saved_secret_unavailable' }] } });
  expect(presentation?.lines[0]).toContain('Journal');
  expect(presentation?.lines[0]).toMatch(/saved secret.*start a new session/i);
});

describe('describeCapabilityNotice for a Skill that did not load', () => {
  it('identifies an unreadable Skill by its id, never as unnamed, without printing the whole id', () => {
    const presentation = describeCapabilityNotice(
      skillNotice(SKILL_ID, SKILL_ID),
    );
    expect(presentation?.lines).toHaveLength(1);
    expect(presentation?.lines[0]).toContain(SKILL_ID.split('-')[0]);
    expect(presentation?.lines[0]).not.toContain(SKILL_ID);
    expect(presentation?.lines[0]).not.toMatch(/unnamed/i);
    // The one place to fix it still names the Skill by its id.
    expect(presentation?.href).toContain(SKILL_ID);
  });

  it('keeps the name of a Skill whose name is known', () => {
    const presentation = describeCapabilityNotice(
      skillNotice('release-notes', SKILL_ID),
    );
    expect(presentation?.lines[0]).toContain('release-notes');
  });
});

describe('describeCapabilityNotice reasons', () => {
  function notice(items: ReadonlyArray<Record<string, string>>) {
    return { type: 'message', [SESSION_CAPABILITY_NOTICE_SIDECAR_KEY]: { v: 1, items } };
  }

  it('names an unreadable MCP catalog without exposing its transport reason', () => {
    const presentation = describeCapabilityNotice(notice([{
      kind: 'mcp_server', name: 'Saved MCP servers', code: 'mcp_catalog_unavailable', detail: 'unreachable',
    }]));
    expect(presentation?.lines).toEqual(['Your MCP servers couldn’t start · they couldn’t be read when this was started']);
  });

  it('shows a distinct reason for each Pi MCP startup failure', () => {
    const causes = ['mcp_spawn_failed', 'mcp_initialize_failed', 'mcp_list_failed'];
    const server = { kind: 'mcp_server', name: 'tracker', itemId: 'mcp-1' };
    const control = describeCapabilityNotice(notice([{ ...server, code: 'mcp_unknown_failure' }]));
    const lines = causes.map(code => describeCapabilityNotice(notice([{ ...server, code }]))?.lines[0]);

    expect(control?.lines[0]).toBeDefined();
    for (const [index, code] of causes.entries()) {
      expect(lines[index]).toBeDefined();
      expect(lines[index]).not.toBe(control?.lines[0]);
      expect(lines[index]).not.toContain(code);
    }
    expect(new Set(lines).size).toBe(causes.length);
  });

  it('names plugins that could not be checked, in words of the App, and leads to Plugins', () => {
    const detail = 'stored English of the runner';
    const presentation = describeCapabilityNotice(notice(['Acme Tools', 'Codex'].map(name => (
      { kind: 'mcp_server', name, code: 'plugin_account_census_failed', detail }))));
    expect(presentation?.lines).toHaveLength(2);
    expect(presentation?.lines[0]).toContain('Acme Tools');
    expect(presentation?.lines[1]).toContain('Codex');
    for (const line of presentation?.lines ?? []) {
      expect(line).toContain(' · ');
      expect(line).not.toContain(detail);
    }
    expect(presentation?.href).toBe('/settings/plugins');
    // The plugin is what is missing; nothing of that name failed to start.
    const server = describeCapabilityNotice(notice([{ kind: 'mcp_server', name: 'Codex', code: 'mcp_unavailable' }]));
    expect(presentation?.lines[1]?.split(' · ')[0]).not.toBe(server?.lines[0]);
  });

  it('says one sentence without a name when no plugin could be checked, and leads to Plugins', () => {
    const presentation = describeCapabilityNotice(notice([
      { kind: 'mcp_server', name: 'stored name', code: 'plugin_account_list_failed', detail: 'stored English of the runner' }]));
    expect(presentation?.lines).toHaveLength(1);
    expect(presentation?.lines[0]).not.toMatch(/stored/);
    expect(presentation?.href).toBe('/settings/plugins');
  });

  it('says why in words and never prints a stored code', () => {
    const presentation = describeCapabilityNotice(notice([
      { kind: 'skill', name: 'release-notes', itemId: SKILL_ID, code: 'skills_unavailable', detail: 'content_unreadable' },
      { kind: 'mcp_server', name: 'linear-remote', itemId: 'mcp-1', code: 'mcp_unavailable', detail: 'mcp_request_auth_unavailable' },
      { kind: 'mcp_server', name: 'tracker', itemId: 'mcp-2', code: 'mcp_unavailable', detail: 'some_future_code' },
    ]));
    const text = presentation?.lines.join('\n') ?? '';
    expect(text).not.toMatch(/content_unreadable|mcp_request_auth_unavailable|some_future_code/);
    // Known codes still explain themselves; an unknown code leaves just the title.
    expect(presentation?.lines[0]).toContain(' · ');
    expect(presentation?.lines[1]).toContain(' · ');
    expect(presentation?.lines[2]).not.toContain(' · ');
  });

  it('shows the Skills sentence alone for the codes the runner now sends, never the code', () => {
    // The CLI skill notice details for a retired scope, a forwarded catalog reason and an executor's own words.
    const details = ['scope_retired', 'encryption_material_unavailable', 'skill_preparation_failed'];
    const presentation = describeCapabilityNotice(notice(details.map(detail => (
      { kind: 'skill', name: 'Skills', code: 'skills_unavailable', detail }))));
    expect(presentation?.lines).toHaveLength(3);
    for (const line of presentation?.lines ?? []) {
      expect(line).toContain('Skills');
      expect(line).not.toContain(' · ');
    }
  });
});
