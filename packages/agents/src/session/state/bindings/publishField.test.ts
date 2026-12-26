import { describe, expect, it } from 'vitest';
import { createSessionOwnerMetadataV1 } from '@happier-dev/protocol';

import { clearSessionStateFieldFromMetadata, createSessionStateFieldMetadataUpdater, readSessionStateFieldFromMetadata, writeSessionStateFieldToMetadata } from './publishField.js';

describe('readSessionStateFieldFromMetadata', () => {
  it('retains a private template instance while preserving unrelated metadata and clears only that field', () => {
    const instance = { v: 1 as const, source: { kind: 'artifact' as const, serverId: 'author-home', artifactId: 'release' },
      acceptedVersion: '1.2.3', acceptedBase: { serverId: 'recipient-home', artifactId: 'private-base' },
      installedRole: { id: 'template-role', revision: { headerVersion: 1, bodyVersion: 1 } }, installedPreset: { id: 'template-preset', revision: 1 }, skillIds: { research: 'recipient-skill' }, mcpServerIds: { search: 'recipient-mcp' }, follow: true, skippedVersion: '1.3.0' };
    const metadata = { path: '/repo', work: { memoryEnabled: true,
      templateDraftRef: { serverId: 'home', artifactId: 'own-draft' }, futureWork: { retained: true } } };
    const next = writeSessionStateFieldToMetadata(metadata, 'intent.templateInstance', instance);
    expect(readSessionStateFieldFromMetadata(next, 'intent.templateInstance')).toEqual(instance);
    expect(next).toEqual({ ...metadata, work: { ...metadata.work, templateInstance: instance } });
    expect(writeSessionStateFieldToMetadata(next, 'intent.templateInstance', { ...instance })).toBe(next);
    expect(clearSessionStateFieldFromMetadata(next, 'intent.templateInstance')).toEqual(metadata);
    expect(readSessionStateFieldFromMetadata({ work: { templateInstance: { ...instance, acceptedVersion: 'latest' } } },
      'intent.templateInstance')).toBeUndefined();
    expect(createSessionOwnerMetadataV1({ metadata: { work: { templateInstance: instance } } }))
      .toEqual({ ok: true, ownerMetadata: { v: 1, work: { templateInstance: instance } } });
    const communityInstance = { ...instance, v: 2 as const,
      source: { kind: 'registry' as const, registryItem: { sourceId: 'community', itemId: 'garden-bot', version: '1.2.3' } } };
    const communityMetadata = writeSessionStateFieldToMetadata(metadata, 'intent.templateInstance', communityInstance);
    expect(readSessionStateFieldFromMetadata(communityMetadata, 'intent.templateInstance')).toEqual(communityInstance);
    expect(createSessionOwnerMetadataV1({ metadata: { work: { templateInstance: communityInstance } } }))
      .toEqual({ ok: true, ownerMetadata: { v: 1, work: { templateInstance: communityInstance } } });
  });
  it('retains the private template address through the registered metadata writer and clears it independently', () => {
    const ref = { serverId: 'home', artifactId: '7e23f798-230a-42f3-931f-e38b20736333' };
    const metadata = { work: { memoryEnabled: true } };
    const next = writeSessionStateFieldToMetadata(metadata, 'intent.templateDraftRef', ref);
    expect(readSessionStateFieldFromMetadata(next, 'intent.templateDraftRef')).toEqual(ref);
    expect(next).toEqual({ work: { memoryEnabled: true, templateDraftRef: ref } });
    expect(writeSessionStateFieldToMetadata(next, 'intent.templateDraftRef', { ...ref })).toBe(next);
    expect(clearSessionStateFieldFromMetadata(next, 'intent.templateDraftRef')).toEqual(metadata);
  });
  it('attaches and detaches an approval profile against the reviewed Session revision', () => {
    const metadata = { approvalProfileId: 'builtin:read-propose', approvalProfileTeamOrGroupDerived: true, path: '/repo' };
    const stale = createSessionStateFieldMetadataUpdater('intent.approvalProfileId', 'builtin:full-trust', 4);
    expect(() => stale(metadata, 5)).toThrowError(expect.objectContaining({ code: 'conflict' }));
    const attach = createSessionStateFieldMetadataUpdater('intent.approvalProfileId', 'builtin:apply-safe', 4);
    expect(attach(metadata, 4)).toEqual({ ...metadata, approvalProfileId: 'builtin:apply-safe', approvalProfileTeamOrGroupDerived: false });
    expect(attach({ ...metadata, path: '/renamed' }, 5)).toEqual({ path: '/renamed', approvalProfileId: 'builtin:apply-safe', approvalProfileTeamOrGroupDerived: false });
    expect(() => attach({ ...metadata, approvalProfileId: 'builtin:full-trust' }, 6))
      .toThrowError(expect.objectContaining({ code: 'conflict' }));
    expect(clearSessionStateFieldFromMetadata(metadata, 'intent.approvalProfileId')).toEqual({ ...metadata, approvalProfileId: null, approvalProfileTeamOrGroupDerived: false });
  });
  it('sets, reads and clears registered retry progress without publishing equal progress again', () => {
    const progress = { turnId: 'turn-1', phase: 'retrying', attempt: 2, reason: 'connection_failed' } as const;
    const original = { path: '/tmp/project' };
    const updated = writeSessionStateFieldToMetadata(original, 'runtime.turnProgress', progress);
    expect(updated).toEqual({ ...original, sessionTurnProgressV1: progress });
    expect(readSessionStateFieldFromMetadata(updated, 'runtime.turnProgress')).toEqual(progress);
    expect(writeSessionStateFieldToMetadata(updated, 'runtime.turnProgress', { ...progress })).toBe(updated);
    expect(createSessionStateFieldMetadataUpdater('runtime.turnProgress', null)(updated)).toEqual(original);
    expect(clearSessionStateFieldFromMetadata(updated, 'runtime.turnProgress')).toEqual(original);
    expect(readSessionStateFieldFromMetadata(original, 'runtime.turnProgress')).toBeUndefined();
  });
  it('requires the reviewed field value and treats null as an absent nullable field', () => {
    const metadata = { work: { memoryEnabled: false }, summary: { text: 'Before', updatedAt: 1 } };
    const mismatch = createSessionStateFieldMetadataUpdater('intent.memoryEnabled', true, undefined, false);
    expect(() => mismatch({ work: { memoryEnabled: true } }))
      .toThrowError(expect.objectContaining({ code: 'conflict', retryable: false }));
    const update = createSessionStateFieldMetadataUpdater('intent.memoryEnabled', true, undefined, false);
    expect(update(metadata).work?.memoryEnabled).toBe(true);
    const unrelated = { ...metadata, summary: { text: 'Concurrent title', updatedAt: 2 } };
    expect(update(unrelated)).toEqual({ ...unrelated, work: { memoryEnabled: true } });
    expect(() => update({ ...unrelated, work: { memoryEnabled: true } }))
      .toThrowError(expect.objectContaining({ code: 'conflict', retryable: false }));
    const ref = { serverId: 'home', artifactId: '7e23f798-230a-42f3-931f-e38b20736333' };
    const initialize = createSessionStateFieldMetadataUpdater('intent.templateDraftRef', ref, undefined, null);
    expect(initialize({ path: '/repo' })).toEqual({ path: '/repo', work: { templateDraftRef: ref } });
    const requiresAbsent = createSessionStateFieldMetadataUpdater('intent.templateDraftRef', ref, undefined, null);
    expect(() => requiresAbsent({ work: { templateDraftRef: ref } }))
      .toThrowError(expect.objectContaining({ code: 'conflict', retryable: false }));
    expect(metadata.work.memoryEnabled).toBe(false);
  });
  it('requires the caller revision on the first read, then preserves unrelated retry changes', () => {
    const metadata = { work: { memoryEnabled: false }, summary: { text: 'Before', updatedAt: 1 } };
    const stale = createSessionStateFieldMetadataUpdater('intent.memoryEnabled', true, 4);
    expect(() => stale(metadata, 5)).toThrowError(expect.objectContaining({ code: 'conflict', retryable: false }));
    expect(() => stale(metadata)).toThrowError(expect.objectContaining({ code: 'conflict' }));
    const update = createSessionStateFieldMetadataUpdater('intent.memoryEnabled', true, 4);
    expect(update(metadata, 4).work?.memoryEnabled).toBe(true);
    const changed = { ...metadata, summary: { text: 'Concurrent title', updatedAt: 2 } };
    expect(update(changed, 5)).toEqual({ ...changed, work: { memoryEnabled: true } });
    expect(() => update({ ...changed, work: { memoryEnabled: true } }, 6))
      .toThrowError(expect.objectContaining({ code: 'conflict' }));
  });
  it('compares semantic field values independently of JSON key order and snapshots an in-place competing change', () => {
    const preference = { providerContributionId: 'example.voice/speech', settingFieldPath: 'voice', value: { id: 'original', language: 'en' } };
    const update = createSessionStateFieldMetadataUpdater('intent.voicePreference', null);
    update({ work: { voicePreference: preference } });
    expect(update({ work: { memoryEnabled: true, voicePreference: { ...preference, value: { language: 'en', id: 'original' } } } }))
      .toEqual({ work: { memoryEnabled: true } });
    preference.value.id = 'competing';
    expect(() => update({ work: { voicePreference: preference } })).toThrowError(expect.objectContaining({ code: 'conflict' }));
  });
  it('annotates and clears an explanation without rewriting work or runtime facts', () => {
    const metadata = { work: { memoryEnabled: true }, runtimeActivityState: 'running' };
    const updated = writeSessionStateFieldToMetadata(metadata, 'display.statusReason', 'Waiting for build');
    expect(updated).toEqual({ ...metadata, work: { memoryEnabled: true, statusReason: 'Waiting for build', statusReasonSetAt: expect.any(Number) } });
    expect(readSessionStateFieldFromMetadata(updated, 'display.statusReason')).toBe('Waiting for build');
    expect(writeSessionStateFieldToMetadata(updated, 'display.statusReason', 'Waiting for build')).toBe(updated);
    const cleared = { ...metadata, work: { memoryEnabled: true, statusReasonSetAt: expect.any(Number) } };
    expect(clearSessionStateFieldFromMetadata(updated, 'display.statusReason')).toEqual(cleared);
    // What the Agent wrote beside it may be older than this clear, so the time stays even when nothing else was there.
    expect(clearSessionStateFieldFromMetadata(metadata, 'display.statusReason')).toEqual(cleared);
    const progress = { done: 2, total: 4, label: 'Build' };
    const counted = writeSessionStateFieldToMetadata(updated, 'display.statusProgress', progress);
    expect(readSessionStateFieldFromMetadata(counted, 'display.statusProgress')).toEqual(progress);
    expect(writeSessionStateFieldToMetadata(counted, 'display.statusProgress', { ...progress })).toBe(counted);
    expect(counted.work).toMatchObject({ statusProgressSetAt: expect.any(Number) });
    expect(writeSessionStateFieldToMetadata(counted, 'display.statusProgress', 'clear'))
      .toEqual({ ...cleared, work: { ...cleared.work, statusProgressSetAt: expect.any(Number) } });
  });
  it('reads a bound field through the canonical binding', () => {
    expect(readSessionStateFieldFromMetadata({
      summary: { text: 'Canonical title', updatedAt: 12 },
    }, 'display.title')).toBe('Canonical title');
  });

  it('returns undefined for a field with no metadata binding', () => {
    expect(readSessionStateFieldFromMetadata({}, 'view.attention')).toBeUndefined();
  });

  it('preserves neighboring work and view choices while updating and clearing bound preferences', () => {
    const voicePreference = { providerContributionId: 'happier.voice.xai/realtime', settingFieldPath: 'voice', value: 'voice' };
    const metadata = { work: { voicePreference, memoryEnabled: false, futureWork: { retained: true },
      viewPreferences: { showToolCalls: false, futureView: 'retained' } } };
    expect(readSessionStateFieldFromMetadata(metadata, 'intent.voicePreference')).toEqual(voicePreference);
    expect(readSessionStateFieldFromMetadata(metadata, 'view.transcriptToolCalls')).toBe('grouped');
    const enabled = writeSessionStateFieldToMetadata(
      writeSessionStateFieldToMetadata(metadata, 'intent.memoryEnabled', true), 'view.transcriptToolCalls', 'hidden');
    expect(readSessionStateFieldFromMetadata(enabled, 'intent.memoryEnabled')).toBe(true);
    expect(readSessionStateFieldFromMetadata(enabled, 'view.transcriptToolCalls')).toBe('hidden');
    expect(clearSessionStateFieldFromMetadata(
      clearSessionStateFieldFromMetadata(enabled, 'view.transcriptToolCalls'), 'intent.voicePreference'))
      .toEqual({ work: { memoryEnabled: true, futureWork: { retained: true }, viewPreferences: { futureView: 'retained' } } });
    expect(metadata.work.viewPreferences.showToolCalls).toBe(false);
    expect(metadata.work.memoryEnabled).toBe(false);
  });
});
