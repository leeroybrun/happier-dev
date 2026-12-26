import { describe, expect, it, vi } from 'vitest';
import { native, target, png, captureResult } from './nativeComputerBoundary.testkit';

import { createManagedComputerDriver } from './managedComputerDriver';
import { createComputerCaptureSource } from '../source';
import { createComputerRoutes } from '../routes';
import { createMachineLiveStreamCaptureRegistry } from '../../peer/mediation/stream/captureRegistry';
import { createDaemonMachineLiveStreamCaptureAdapter } from '../../peer/mediation/stream/captureAdapter';
import { startMachineLiveStreamFramePump } from '../../peer/mediation/stream/framePump';
import { createMachineLiveStreamRelayTerminator } from '../../peer/mediation/stream/relay';
import { createCliActionExecutorHarness } from '@/session/actions/createCliActionExecutorHarness';
import { createDaemonRuntimeActionExecutor } from '../../runtimeActionExecutor';
import type { MachineLiveStreamFrameV1, MachineLiveStreamRelayEnvelopeV1 } from '@happier-dev/protocol';
import { ActionsSettingsV1Schema, FeaturesResponseSchema, decideApprovalRequestTransition, type ApprovalRequest } from '@happier-dev/protocol';
import { ComputerSelectedTargetResponseV1Schema } from '@happier-dev/protocol/computer/v1';
import { createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';


describe('native primary-display and macOS contract', () => {
  it('transfers text clipboard without capturing or retaining clipboard content in observations', async () => {
    let clipboard: string | null = 'remote 日本';
    native.call.mockImplementation(async ({ name, arguments: args }) => {
      if (name === 'clipboard_read') return { structuredContent: { supported: true, types: ['text/plain'], text: clipboard } };
      if (name === 'clipboard_write') { clipboard = String(args.text); return { structuredContent: { supported: true, written_type: 'text' } }; }
      throw new Error('Clipboard must not capture or inject input');
    });
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/native-driver' });
    try {
      expect(await driver.clipboard?.(target, { kind: 'read' })).toEqual({ ok: true, text: 'remote 日本' });
      expect(await driver.clipboard?.(target, { kind: 'write', text: 'local 👋' })).toEqual({ ok: true });
      expect(clipboard).toBe('local 👋');
      expect(native.tools).toEqual([{ name: 'clipboard_read', arguments: { include_text: true } },
        { name: 'clipboard_write', arguments: { text: 'local 👋' } }]);
      clipboard = null;
      expect(await driver.clipboard?.(target, { kind: 'read' })).toEqual({ ok: false, code: 'clipboard_text_unavailable' });
    } finally { await driver.close(); }
  });
  it('refuses modified clicks when the pinned native click contract cannot represent modifiers', async () => {
    native.call.mockImplementation(async ({ name }) => name === 'get_window_state' ? captureResult()
      : name === 'check_permissions' ? { structuredContent: { x11: true, xsend_event: true } }
        : { structuredContent: { effect: 'unverifiable' } });
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/native-driver' });
    try {
      const capture = await driver.capture(target);
      expect(await driver.input(target, capture.captureId, { kind: 'click', x: 10, y: 20, modifiers: ['control'] }))
        .toEqual({ status: 'failed', code: 'input_not_supported' });
      expect(native.tools.some(tool => tool.name === 'click')).toBe(false);
    } finally { await driver.close(); }
  });
  it('admits X11 input permissions once per connection and leaves later refusals to the native operation', async () => {
    const display = { kind: 'display', displayId: ':73' } as const;
    native.call.mockImplementation(async ({ name }) => name === 'check_permissions'
      ? { structuredContent: { x11: true, xsend_event: true } }
      : { structuredContent: { effect: 'unverifiable' } });
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/native-driver' });
    try {
      expect(await driver.input(display, null, { kind: 'press', key: 'a' })).toEqual({ status: 'dispatched' });
      expect(await driver.input(display, null, { kind: 'type', text: 'hello' })).toEqual({ status: 'dispatched' });
      expect(native.tools.filter(tool => tool.name === 'check_permissions')).toHaveLength(1);
      expect(native.tools.filter(tool => tool.name === 'press_key' || tool.name === 'type_text')).toHaveLength(2);
    } finally { await driver.close(); }
  });
  it.each(['stop', 'take control', 'stop sharing', 'finish'] as const)(
    'delivers long Unicode text in order and drains only the current native piece on %s', async mode => {
      const expected = 'a👩🏽‍💻e\u0301\n'.repeat(1_000);
      const pieces: string[] = [];
      const started = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      native.call.mockImplementation(async ({ name, arguments: args }) => {
        if (name === 'get_window_state') return captureResult();
        if (name === 'type_text') {
          pieces.push(String(args.text));
          if (pieces.length === 1) {
            started.resolve();
            await release.promise;
          }
        }
        return { structuredContent: { effect: 'unverifiable' } };
      });
      const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/native-driver' });
      const source = createComputerCaptureSource({ sessionId: 'long-text', target, createDriver: async () => driver });
      const stop = new AbortController();
      try {
        const observation = await source.observe();
        const operation = { kind: 'type', text: expected } as const;
        const typing = source.input(observation.captureId, operation, 'agent', stop.signal);
        await started.promise;
        const interruption = mode === 'take control' ? source.interrupt() : mode === 'stop sharing' ? source.close() : undefined;
        if (mode === 'stop') stop.abort();
        release.resolve();
        const outcome = await typing;
        await interruption;
        const intactBoundary = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(expected);
        let offset = 0;
        for (const piece of pieces) {
          expect(piece.length).toBeGreaterThan(0);
          expect(intactBoundary.containing(offset)?.index).toBe(offset);
          offset += piece.length;
        }
        if (mode === 'finish') {
          expect(pieces.length).toBeGreaterThan(1);
          expect(pieces.join('')).toBe(expected);
          expect(outcome).toMatchObject({ status: 'dispatched' });
        } else {
          expect(pieces).toHaveLength(1);
          expect(pieces[0]).toBe(expected.slice(0, offset));
          expect(offset).toBeLessThan(expected.length);
          expect(outcome).toMatchObject({ status: 'interrupted', completion: 'known', code: 'text_partially_typed' });
        }
      } finally { release.resolve(); await source.close(); await driver.close(); }
    },
  );

  it('consumes admitted agent authority without a second present-user floor at the Computer route', async () => {
    native.call.mockImplementation(async ({ name }) => name === 'list_windows' ? { structuredContent: {
      windows: [{ pid: target.pid, window_id: target.windowId, title: 'Fixture' }],
    } } : name === 'get_window_state' ? captureResult() : { structuredContent: {} });
    const registry = createMachineLiveStreamCaptureRegistry();
    const routes = createComputerRoutes({ machineId: 'machine', registry,
      executablePath: '/managed/native-driver', defaultDisplayId: target.displayId });
    const context = { authority: 'account_automation' as const, defaultSessionId: 'session' };
    try {
      expect(await routes.dispatch('computer.targets.list', { machineId: 'machine', displayId: target.displayId }, context))
        .toMatchObject({ targets: [{ target, title: 'Fixture' }] });
      expect(await routes.dispatch('computer.targets.list', { machineId: 'another-machine' }, context))
        .toMatchObject({ ok: false, errorCode: 'computer_machine_mismatch' });
      expect(await routes.dispatch('computer.targets.list', { machineId: 'machine' }, { authority: 'account_automation' }))
        .toMatchObject({ ok: false, errorCode: 'computer_session_required' });
    } finally { await routes.dispose(); }
  });

  function desktopResult(platform: 'linux' | 'macos' = 'linux') {
    return { content: [{ type: 'image', mimeType: 'image/png', data: png }], structuredContent: {
      platform, display: 'primary', capture_id: 'desktop-capture', screenshot_width: 200, screenshot_height: 100,
      screen_width: platform === 'macos' ? 100 : 200, screen_height: platform === 'macos' ? 50 : 100,
      ...(platform === 'macos' ? { scale_factor: 2 } : { frame_scale: 1 }),
    } };
  }

  it('delivers display hover through the real relay and native driver without pressing a button', async () => {
    const display = { kind: 'display', displayId: ':73' } as const;
    native.call.mockImplementation(async ({ name }) => name === 'list_windows' ? { structuredContent: { windows: [] } }
      : name === 'get_desktop_state' ? desktopResult()
      : name === 'get_screen_size' ? { structuredContent: { width: 200, height: 100, scale_factor: 1 } }
        : name === 'check_permissions' ? { structuredContent: { x11: true, xsend_event: true } }
          : { structuredContent: { effect: 'unverifiable' } });
    const registry = createMachineLiveStreamCaptureRegistry();
    const routes = createComputerRoutes({ machineId: 'machine', registry, defaultDisplayId: display.displayId,
      executablePath: '/managed/native-driver' });
    const selection = ComputerSelectedTargetResponseV1Schema.parse(await routes.dispatch('computer.target.select',
      { machineId: 'machine', target: display }, { authority: 'present_user', defaultSessionId: 'hover', bypassApprovals: true }));
    const registered = registry.resolve({ sourceId: selection.sourceId });
    if (!registered.ok || !registered.source.computer) throw new Error('Missing selected Computer source');
    const source = registered.source.computer;
    const now = Date.now();
    const relay = createMachineLiveStreamRelayTerminator({ machineId: 'machine', captureAdapter: createDaemonMachineLiveStreamCaptureAdapter(registry),
      nowMs: Date.now, emitEnvelope: () => {} });
    try {
      expect(await relay.start({ v: 1, streamId: 'hover', streamFamily: 'screen', sourceId: source.sourceId,
        routeKind: 'server_relay', sourceMachineId: 'machine', targetMachineId: 'machine', codecId: 'image.frame.v1',
        authorization: { payload: { v: 1, grantId: 'hover-grant', accountId: 'account', sourceMachineId: 'machine',
          targetMachineId: 'machine', flowKind: 'live_stream', routeKind: 'server_relay', streamId: 'hover',
          streamFamily: 'screen', sourceId: source.sourceId, codecId: 'image.frame.v1', iat: now, exp: now + 60_000,
          aud: 'happier-live-stream-relay-authorization' }, signature: { keyId: 'key', alg: 'Ed25519', valueBase64Url: 'AQID' } },
      }, 'present_user')).toEqual({ ok: true, streamId: 'hover' });
      await vi.waitFor(() => expect(native.tools.some(tool => tool.name === 'get_desktop_state')).toBe(true));
      const before = source.status();
      expect(relay.applyControl({ v: 1, sourceMachineId: 'machine', targetMachineId: 'machine', message: {
        kind: 'sideband_control', control: { v: 1, streamId: 'hover', sourceId: source.sourceId,
          eventId: 'hover-denied', kind: 'move', x: 0.25, y: 0.75 },
      } })).toMatchObject({ ok: false });
      expect(source.status()).toEqual(before);
      expect(native.tools.some(tool => tool.name === 'move_cursor')).toBe(false);
      await source.interrupt();
      expect(relay.applyControl({ v: 1, sourceMachineId: 'machine', targetMachineId: 'machine', message: {
        kind: 'sideband_control', control: { v: 1, streamId: 'hover', sourceId: source.sourceId,
          eventId: 'hover-1', kind: 'move', x: 0.25, y: 0.75 },
      } })).toEqual({ ok: true });
      await vi.waitFor(() => expect(native.tools.find(tool => tool.name === 'move_cursor')?.arguments)
        .toEqual({ x: 50, y: 75, scope: 'desktop', ...(process.platform === 'darwin' ? { delivery_mode: 'foreground' } : {}) }));
      expect(native.tools.some(tool => ['click', 'drag', 'press_key'].includes(tool.name))).toBe(false);
    } finally { await relay.dispose(); await routes.dispose(); }
  });

  it('carries the enumerated primary-display label through selection and subsequent target reads', async () => {
    native.call.mockImplementation(async ({ name }) => name === 'list_windows' ? { structuredContent: { windows: [] } }
      : name === 'get_screen_size' ? { structuredContent: { width: 200, height: 100, scale_factor: 1 } }
        : name === 'get_desktop_state' ? desktopResult() : { structuredContent: { x11: true, xsend_event: false } });
    const registry = createMachineLiveStreamCaptureRegistry();
    const routes = createComputerRoutes({ machineId: 'machine', registry, executablePath: '/managed/native-driver', defaultDisplayId: ':73' });
    try {
      expect(await routes.dispatch('computer.targets.list', { machineId: 'machine' },
        { authority: 'account_automation', defaultSessionId: 'session', bypassApprovals: true }))
        .toMatchObject({ targets: [{ target: { kind: 'display', displayId: ':73' }, width: 200, height: 100 }],
          displays: { status: 'available' }, grants: { capture: 'granted', input: 'denied' } });
      expect(registry.list()).toHaveLength(0);
      expect(native.tools.some(tool => tool.name === 'get_desktop_state')).toBe(false);
      const selection = ComputerSelectedTargetResponseV1Schema.parse(await routes.dispatch('computer.target.select',
        { machineId: 'machine', target: { kind: 'display', displayId: ':73' }, access: 'see' },
        { authority: 'present_user', defaultSessionId: 'session' }));
      expect(selection.approvalDisplay.target).toEqual({ kind: 'display', title: 'Main display' });
      expect(await routes.dispatch('computer.target.get', { machineId: 'machine' },
        { authority: 'present_user', defaultSessionId: 'session' }))
        .toMatchObject({ approvalDisplay: { target: { kind: 'display', title: 'Main display' } } });
    } finally { await routes.dispose(); }
  });

  it('offers and works the whole screen with a driver that reads its size through the desktop state', async () => {
    const display = { kind: 'display', displayId: ':73' } as const;
    const { tools } = await native.list();
    native.list.mockResolvedValue({ tools: tools.filter((tool: { name: string }) => tool.name !== 'get_screen_size') });
    let width = 200;
    native.call.mockImplementation(async ({ name, arguments: args }) => name === 'list_windows' ? { structuredContent: { windows: [] } }
      : name === 'get_desktop_state' ? args.metadata_only === 'display'
        ? { structuredContent: { width, height: 100, scale_factor: 1 } } : desktopResult()
        : name === 'check_permissions' ? { structuredContent: { x11: true, xsend_event: true } }
          : { structuredContent: { effect: 'unverifiable' } });
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/native-driver' });
    try {
      expect(await driver.listTargets()).toEqual([expect.objectContaining({ target: display, width: 200, height: 100 })]);
      const capture = await driver.capture(display);
      expect(await driver.input(display, capture.captureId, { kind: 'click', x: 50, y: 25 })).toEqual({ status: 'dispatched' });
      const resized = await driver.capture(display);
      width = 400;
      expect(await driver.input(display, resized.captureId, { kind: 'click', x: 50, y: 25 }))
        .toEqual({ status: 'failed', code: 'stale_capture' });
    } finally { await driver.close(); }
  });

  it('uses a one-shot native desktop capture and refuses replay and changed geometry', async () => {
    const display = { kind: 'display', displayId: ':73' } as const;
    let width = 200;
    let scale = 1;
    native.call.mockImplementation(async ({ name, arguments: args }) => name === 'get_desktop_state' ? desktopResult()
      : name === 'get_screen_size' ? { structuredContent: { width, height: 100, scale_factor: scale } }
        : name === 'check_permissions' ? { structuredContent: { x11: true, xsend_event: true } }
          : args.delivery_mode === 'background' ? { isError: true, structuredContent: { effect: 'refused', code: 'background_unavailable' } }
            : { structuredContent: { effect: 'unverifiable' } });
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/native-driver' });
    try {
      const capture = await driver.capture(display);
      expect(capture.geometry).toMatchObject({ captureWidth: 200, captureHeight: 100, nativeWidth: 200,
        nativeHeight: 100, originX: 0, originY: 0, scaleX: 1, scaleY: 1 });
      expect(capture.accessibility).toMatchObject({ nodes: [], complete: false });
      expect(await driver.input(display, capture.captureId, { kind: 'click', x: 50, y: 25 })).toEqual({ status: 'dispatched' });
      expect(native.tools.find(tool => tool.name === 'click')?.arguments).toMatchObject({
        target: { kind: 'desktop', display_id: 'primary' }, capture_id: capture.captureId, x: 50, y: 25,
      });
      expect(await driver.input(display, capture.captureId, { kind: 'click', x: 50, y: 25 }))
        .toEqual({ status: 'failed', code: 'stale_capture' });
      const fresh = await driver.capture(display);
      width = 400;
      expect(await driver.input(display, fresh.captureId, { kind: 'click', x: 50, y: 25 }))
        .toEqual({ status: 'failed', code: 'stale_capture' });
      width = 200;
      const rescaled = await driver.capture(display);
      scale = 2;
      expect(await driver.input(display, rescaled.captureId, { kind: 'click', x: 50, y: 25 }))
        .toEqual({ status: 'failed', code: 'stale_capture' });
      expect(native.tools.filter(tool => tool.name === 'click')).toHaveLength(1);
    } finally { await driver.close(); }
  });

  it('keeps the previous CUA capture usable when canceled during the permission probe', async () => {
    const display = { kind: 'display', displayId: ':73' } as const;
    const permissions = { structuredContent: { x11: true, xsend_event: true } };
    const probeStarted = Promise.withResolvers<void>();
    const probeReply = Promise.withResolvers<typeof permissions>();
    native.call.mockImplementation(async ({ name }) => name === 'check_permissions' ? permissions
      : name === 'get_desktop_state' ? desktopResult()
        : name === 'get_screen_size' ? { structuredContent: { width: 200, height: 100, scale_factor: 1 } }
          : { structuredContent: { effect: 'unverifiable' } });
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/cua-driver' });
    const controller = new AbortController();
    const reason = new Error('capture canceled');
    try {
      const previous = await driver.capture(display);
      native.call.mockImplementationOnce(async ({ name }) => {
        expect(name).toBe('check_permissions');
        probeStarted.resolve();
        return probeReply.promise;
      });
      const pending = driver.capture(display, { signal: controller.signal });
      await probeStarted.promise;
      controller.abort(reason);
      probeReply.resolve(permissions);
      await expect(pending).rejects.toBe(reason);
      expect(native.tools.filter(tool => tool.name === 'get_desktop_state')).toHaveLength(1);
      expect(await driver.input(display, previous.captureId, { kind: 'click', x: 50, y: 25 })).toEqual({ status: 'dispatched' });
    } finally { probeReply.resolve(permissions); await driver.close(); }
  });

  it('keeps macOS capture and input grants independent and does not inject Linux desktop variables', async () => {
    vi.stubGlobal('process', { ...process, platform: 'darwin' });
    vi.stubEnv('DISPLAY', ':inherited-linux-display');
    vi.stubEnv('XAUTHORITY', '/inherited-linux-auth');
    native.call.mockImplementation(async ({ name }) => name === 'check_permissions'
      ? { structuredContent: { screen_recording: true, accessibility: false } }
      : name === 'list_windows' ? { structuredContent: { windows: [{ pid: 42, window_id: 123, title: 'Editor' }] } }
        : name === 'get_screen_size' ? { structuredContent: { width: 100, height: 50, scale_factor: 2 } }
          : name === 'get_window_state' ? { ...captureResult(), structuredContent: { ...captureResult().structuredContent,
            window_bounds: { x: -20, y: 30, width: 100, height: 50 }, elements: [] } }
          : desktopResult('macos'));
    const driver = await createManagedComputerDriver({ displayId: 'primary', executablePath: '/managed/native-driver' });
    try {
      expect(await driver.checkPermissions()).toEqual({ capture: 'granted', input: 'denied' });
      expect(await driver.listTargets()).toEqual(expect.arrayContaining([
        expect.objectContaining({ target: { kind: 'window', displayId: 'primary', pid: 42, windowId: 123 } }),
        expect.objectContaining({ target: { kind: 'display', displayId: 'primary' }, label: 'Main display', title: 'Main display' }),
      ]));
      const capture = await driver.capture({ kind: 'display', displayId: 'primary' });
      expect(capture.geometry).toMatchObject({ captureWidth: 200, captureHeight: 100, nativeWidth: 100,
        nativeHeight: 50, scaleX: 0.5, scaleY: 0.5 });
      expect(await driver.input({ kind: 'display', displayId: 'primary' }, capture.captureId, { kind: 'click', x: 1, y: 1 }))
        .toEqual({ status: 'failed', code: 'input_permission_denied' });
      expect(native.tools.some(tool => tool.name === 'click')).toBe(false);
      expect(native.instances[0]?.parameters.env).not.toHaveProperty('DISPLAY');
      expect(native.instances[0]?.parameters.env).not.toHaveProperty('XAUTHORITY');
      const window = await driver.capture({ ...target, displayId: 'primary' });
      expect(window.geometry).toMatchObject({ originX: -20, originY: 30, scaleX: 0.5, scaleY: 0.5 });
      expect(native.tools.find(tool => tool.name === 'get_window_state')?.arguments)
        .toMatchObject({ include_accessibility_tree: false });
      const routes = createComputerRoutes({ machineId: 'machine', registry: createMachineLiveStreamCaptureRegistry(),
        executablePath: '/managed/native-driver', defaultDisplayId: process.env.DISPLAY });
      try {
        expect(await routes.dispatch('computer.targets.list', { machineId: 'machine' },
          { authority: 'account_automation', defaultSessionId: 'session', bypassApprovals: true }))
          .toMatchObject({ displays: { status: 'available' }, grants: { capture: 'granted', input: 'denied' },
            targets: expect.arrayContaining([expect.objectContaining({ target: { kind: 'display', displayId: 'primary' } })]) });
        // An explicit source selector is never silently redirected to the primary desktop.
        expect(await routes.dispatch('computer.targets.list', { machineId: 'machine', displayId: ':73' },
          { authority: 'present_user', defaultSessionId: 'session' }))
          .toMatchObject({ ok: false, errorCode: 'target_unsupported' });
        expect(await routes.dispatch('computer.target.select', { machineId: 'machine', requestedTarget: 'Editor', access: 'see' },
          { authority: 'present_user', defaultSessionId: 'session' }))
          .toMatchObject({ access: 'see', selectedTarget: { kind: 'window', displayId: 'primary', pid: 42, windowId: 123 } });
      } finally { await routes.dispose(); }
    } finally { await driver.close(); }
  });

  it('refuses unknown capture permission and malformed desktop identity or PNG geometry', async () => {
    const display = { kind: 'display', displayId: ':73' } as const;
    let permission: unknown;
    let result = desktopResult();
    native.call.mockImplementation(async ({ name }) => name === 'check_permissions'
      ? { structuredContent: { x11: permission, xsend_event: true } } : result);
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/native-driver' });
    try {
      expect(await driver.checkPermissions()).toEqual({ capture: 'unknown', input: 'granted' });
      await expect(driver.capture(display)).rejects.toMatchObject({ code: 'capture_permission_unknown' });
      expect(native.tools.some(tool => tool.name === 'get_desktop_state')).toBe(false);
      permission = true;
      result = { ...desktopResult(), structuredContent: { ...desktopResult().structuredContent, display: 'another-display' } };
      await expect(driver.capture(display)).rejects.toMatchObject({ code: 'driver_result_invalid' });
      result = { ...desktopResult(), structuredContent: { ...desktopResult().structuredContent, screenshot_width: 201 } };
      await expect(driver.capture(display)).rejects.toMatchObject({ code: 'driver_result_invalid' });
      expect(native.tools.some(tool => tool.name === 'click')).toBe(false);
    } finally { await driver.close(); }
  });
});

describe.skipIf(process.platform !== 'linux')('managed native computer driver (X11)', () => {
  it('preserves a model capture binding across targeted ungrounded keyboard input but never admits an ungrounded click', async () => {
    native.call.mockImplementation(async ({ name }) => name === 'get_window_state' ? captureResult()
      : { structuredContent: { effect: 'unverifiable' } });
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/native-driver' });
    try {
      const capture = await driver.capture(target);
      expect(await driver.input(target, null, { kind: 'press', key: 'Return' })).toEqual({ status: 'dispatched' });
      expect(await driver.input(target, null, { kind: 'click', x: 1, y: 1 })).toEqual({ status: 'failed', code: 'stale_capture' });
      expect(await driver.input(target, capture.captureId, { kind: 'click', x: 1, y: 1 })).toEqual({ status: 'dispatched' });
      expect(native.tools.filter(tool => tool.name === 'get_window_state' && tool.arguments.display_only !== true)).toHaveLength(1);
    } finally { await driver.close(); }
  });

  it.each([
    { displayFirst: false, windowDisplayId: ':73' }, { displayFirst: true, windowDisplayId: ':73' },
    { displayFirst: false, windowDisplayId: ':73.0' }, { displayFirst: true, windowDisplayId: ':73.0' },
  ])('excludes display/window overlap through the registry (display first: $displayFirst, window: $windowDisplayId)', async ({ displayFirst, windowDisplayId }) => {
    native.call.mockImplementation(async ({ name }) => name === 'list_windows'
      ? { structuredContent: { windows: [{ pid: target.pid, window_id: target.windowId, title: 'Editor' }] } }
      : name === 'get_screen_size' ? { structuredContent: { width: 200, height: 100, scale_factor: 1 } }
        : captureResult());
    const registry = createMachineLiveStreamCaptureRegistry();
    const routes = createComputerRoutes({ machineId: 'machine', registry, executablePath: '/managed/native-driver' });
    const display = { kind: 'display', displayId: target.displayId } as const;
    const window = { ...target, displayId: windowDisplayId };
    const first = displayFirst ? display : window;
    const second = displayFirst ? window : display;
    const context = (sessionId: string) => ({ authority: 'account_automation' as const, defaultSessionId: sessionId, bypassApprovals: true });
    try {
      expect(await routes.dispatch('computer.target.select', { machineId: 'machine', target: first }, context('a')))
        .toMatchObject({ selectedTarget: first });
      expect(await routes.dispatch('computer.target.select', { machineId: 'machine', target: second }, context('b')))
        .toMatchObject({ ok: false, errorCode: 'computer_target_in_use' });
      expect(registry.list()).toHaveLength(1);
      expect(await routes.dispatch('computer.control.interrupt', { machineId: 'machine' }, context('a')))
        .toMatchObject({ status: 'interrupted', completion: 'known' });
      expect(registry.list()[0]?.computer?.status()).toMatchObject({ controller: 'human' });
      expect(await routes.dispatch('computer.target.close', { machineId: 'machine' }, context('a')))
        .toMatchObject({ status: 'dispatched' });
      expect(await routes.dispatch('computer.target.select', { machineId: 'machine', target: second }, context('b')))
        .toMatchObject({ selectedTarget: second });
    } finally { await routes.dispose(); }
  });

  it('keeps independent background windows available to separate controllers', async () => {
    const neighbor = { ...target, displayId: ':73.0', windowId: target.windowId + 1 };
    native.call.mockImplementation(async ({ name }) => name === 'list_windows'
      ? { structuredContent: { windows: [target, neighbor].map(window => ({ pid: window.pid, window_id: window.windowId, title: 'Editor' })) } }
      : captureResult());
    const registry = createMachineLiveStreamCaptureRegistry();
    const routes = createComputerRoutes({ machineId: 'machine', registry, executablePath: '/managed/native-driver' });
    try {
      for (const [index, selected] of [target, neighbor].entries()) {
        if (index === 1) {
          expect(await routes.dispatch('computer.target.select', { machineId: 'machine', target: { ...target, displayId: ':73.0' } },
            { authority: 'present_user', defaultSessionId: `independent-${index}` }))
            .toMatchObject({ ok: false, errorCode: 'computer_target_in_use' });
        }
        expect(await routes.dispatch('computer.target.select', { machineId: 'machine', target: selected },
          { authority: 'present_user', defaultSessionId: `independent-${index}` })).toMatchObject({ selectedTarget: selected });
      }
      expect(registry.list()).toHaveLength(2);
    } finally { await routes.dispose(); }
  });

  it('rechecks overlapping native input scope after concurrent selection discovery', async () => {
    native.call.mockImplementation(async ({ name }) => name === 'list_windows'
      ? { structuredContent: { windows: [{ pid: target.pid, window_id: target.windowId, title: 'Editor' }] } }
      : { structuredContent: { width: 200, height: 100, scale_factor: 1 } });
    const registry = createMachineLiveStreamCaptureRegistry();
    const routes = createComputerRoutes({ machineId: 'machine', registry, executablePath: '/managed/native-driver' });
    try {
      const results = await Promise.all([target, { kind: 'display' as const, displayId: target.displayId }].map((selected, index) =>
        routes.dispatch('computer.target.select', { machineId: 'machine', target: selected },
          { authority: 'present_user', defaultSessionId: `overlap-${index}` })));
      expect(results.filter(result => result && typeof result === 'object' && 'selectedTarget' in result)).toHaveLength(1);
      expect(results).toContainEqual(expect.objectContaining({ ok: false, errorCode: 'computer_target_in_use' }));
      expect(registry.list()).toHaveLength(1);
    } finally { await routes.dispose(); }
  });

  it('reads current selected-source grants without picker thumbnails through the status Action', async () => {
    let captureGranted = true;
    native.call.mockImplementation(async ({ name }) => name === 'list_windows'
      ? { structuredContent: { windows: [{ pid: target.pid, window_id: target.windowId, title: 'Editor' }] } }
      : name === 'check_permissions' ? { structuredContent: { x11: captureGranted, xsend_event: true } }
        : name === 'get_screen_size' ? { structuredContent: { width: 200, height: 100, scale_factor: 1 } }
        : (() => { throw new Error('Status must not capture thumbnails'); })());
    const registry = createMachineLiveStreamCaptureRegistry();
    const routes = createComputerRoutes({ machineId: 'machine', registry, executablePath: '/managed/native-driver' });
    const context = { authority: 'account_automation' as const, defaultSessionId: 'status-grants', bypassApprovals: true };
    try {
      expect(await routes.dispatch('computer.target.select', { machineId: 'machine', target }, context)).toMatchObject({ selectedTarget: target });
      expect(await routes.dispatch('computer.control.status', { machineId: 'machine' }, context))
        .toMatchObject({ grants: { capture: 'granted', input: 'granted' } });
      captureGranted = false;
      expect(await routes.dispatch('computer.control.status', { machineId: 'machine' }, context))
        .toMatchObject({ grants: { capture: 'denied', input: 'granted' } });
      expect(native.instances).toHaveLength(2); // Selection discovery plus the retained source, never a frame transport.
      expect(native.tools.some(tool => tool.name === 'get_window_state')).toBe(false);
    } finally { await routes.dispose(); }
  });

  it('lists native app names with person-only preview pixels and an honest display refusal', async () => {
    native.call.mockImplementation(async ({ name }) => name === 'list_windows' ? { structuredContent: {
      windows: [{ pid: target.pid, window_id: target.windowId, title: 'Document', app_name: 'Editor' }],
    } } : name === 'get_window_state' ? captureResult() : { structuredContent: { x11: true, xsend_event: true } });
    const routes = createComputerRoutes({ machineId: 'machine', registry: createMachineLiveStreamCaptureRegistry(),
      executablePath: '/managed/native-driver', defaultDisplayId: ':73' });
    try {
      const human = await routes.dispatch('computer.targets.list', { machineId: 'machine' },
        { authority: 'present_user', defaultSessionId: 'session' });
      expect(human).toMatchObject({ targets: [{ target, title: 'Document', appName: 'Editor',
        thumbnail: { mimeType: 'image/png', base64: png, width: 200, height: 100 } }],
        displays: { status: 'unavailable', code: 'display_enumeration_unsupported' } });
      const captures = native.tools.filter(tool => tool.name === 'get_window_state').length;
      expect(native.tools.find(tool => tool.name === 'get_window_state')?.arguments)
        .toMatchObject({ include_accessibility_tree: false, max_image_dimension: 256 });
      const agent = await routes.dispatch('computer.targets.list', { machineId: 'machine' },
        { authority: 'account_automation', defaultSessionId: 'session', bypassApprovals: true });
      expect(agent).toMatchObject({ targets: [{ target, appName: 'Editor' }] });
      expect(JSON.stringify(agent)).not.toContain('thumbnail');
      expect(native.tools.filter(tool => tool.name === 'get_window_state')).toHaveLength(captures);
    } finally { await routes.dispose(); }
  });

  it('leaves out an app name that is only the program file, so the window is named by its title', async () => {
    const named = (window_id: number, title: string, app_name: string) => ({ pid: target.pid, window_id, title, app_name });
    native.call.mockImplementation(async ({ name }) => name === 'list_windows' ? { structuredContent: {
      windows: [named(1, 'Stock Ledger', 'ledger.py'), named(2, 'Untitled - Notepad', 'Notepad.EXE'), named(3, 'Home', 'Node.js')],
    } } : { structuredContent: { x11: true, xsend_event: true } });
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/cua-driver' });
    try {
      expect((await driver.listTargets()).map(({ title, appName }) => ({ title, appName }))).toEqual([
        { title: 'Stock Ledger', appName: undefined }, { title: 'Untitled - Notepad', appName: undefined },
        { title: 'Home', appName: 'Node.js' },
      ]);
    } finally { await driver.close(); }
  });

  it('requests the full structured accessibility response on every tree read', async () => {
    native.call.mockImplementation(async ({ name }) => name === 'get_window_state' ? captureResult() : { structuredContent: { effect: 'unverifiable' } });
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/cua-driver' });
    try {
      const capture = await driver.capture(target);
      await driver.input(target, capture.captureId, { kind: 'click', x: 1, y: 1 });
      const treeReads = native.tools.filter(tool => tool.name === 'get_window_state' && tool.arguments.include_accessibility_tree === true);
      expect(treeReads).toHaveLength(1);
      // Newer drivers default to a trimmed markdown tree; the structured elements and walk limits need full_output.
      for (const read of treeReads) expect(read.arguments).toMatchObject({ full_output: true });
    } finally { await driver.close(); }
  });


  it('enforces see access for agent Actions while preserving person-owned stream input and app facts', async () => {
    native.call.mockImplementation(async ({ name }) => name === 'list_windows' ? { structuredContent: {
      windows: [{ pid: target.pid, window_id: target.windowId, title: 'Document', app_name: 'Editor' }],
    } } : name === 'get_window_state' ? captureResult() : { structuredContent: { effect: 'unverifiable' } });
    const registry = createMachineLiveStreamCaptureRegistry();
    const routes = createComputerRoutes({ machineId: 'machine', registry, executablePath: '/managed/native-driver' });
    try {
      expect(await routes.dispatch('computer.target.select', { machineId: 'machine', target, access: 'see' },
        { authority: 'present_user', defaultSessionId: 'session' })).toMatchObject({ access: 'see',
          approvalDisplay: { access: 'see', appName: 'Editor' } });
      const source = registry.list()[0]?.computer;
      if (!source) throw new Error('Missing selection');
      const observation = await source.observe();
      expect(await source.input(observation.captureId, { kind: 'click', x: 1, y: 1 }, 'agent'))
        .toMatchObject({ status: 'failed', code: 'computer_access_read_only' });
      expect(await routes.dispatch('computer.input', { machineId: 'machine', captureId: observation.captureId,
        operation: { kind: 'click', x: 1, y: 1 } }, { authority: 'present_user', defaultSessionId: 'session' }))
        .toMatchObject({ status: 'failed', code: 'computer_access_read_only' });
      expect(await routes.dispatch('computer.input', { machineId: 'machine', captureId: observation.captureId,
        operation: { kind: 'click', x: 1, y: 1 } }, { authority: 'account_automation', defaultSessionId: 'session', bypassApprovals: true }))
        .toMatchObject({ status: 'failed', code: 'computer_access_read_only' });
      expect(source.consentGranted()).toBe(false);
      const stream = await source.adapter.start({ streamId: 'stream', streamFamily: 'screen', sourceMachineId: 'machine', targetMachineId: 'machine',
        caps: {}, startRequest: { v: 1, streamId: 'stream', streamFamily: 'screen', sourceId: source.sourceId,
          routeKind: 'loopback_direct', sourceMachineId: 'machine', targetMachineId: 'machine', codecId: 'image.frame.v1' },
        startedAtMs: 0, expiresAtMs: Number.POSITIVE_INFINITY, nowMs: () => 0,
        offerFrame: () => ({ ok: true }), applyControl: () => ({ ok: true }), emitReceipt() {} });
      if (!stream.ok) throw new Error(stream.reasonCode);
      expect(stream.session.applySidebandControl?.({ v: 1, streamId: 'stream', sourceId: source.sourceId, eventId: 'tap-1', kind: 'tap', x: 0.1, y: 0.1 }))
        .toMatchObject({ ok: true });
      await vi.waitFor(() => expect(native.tools.filter(tool => tool.name === 'click')).toHaveLength(1));
      await stream.session.stop();
      expect(await routes.dispatch('computer.target.select', { machineId: 'machine', target, access: 'use' },
        { authority: 'present_user', defaultSessionId: 'session' })).toMatchObject({ access: 'use', consentGranted: false });
    } finally { await routes.dispose(); }
  });

  it('publishes in-flight capture and a normalized clicked accessibility name, then clears activity', async () => {
    let finishCapture: ((value: unknown) => void) | undefined;
    let finishInput: ((value: unknown) => void) | undefined;
    native.call.mockImplementation(({ name, arguments: args }) => name === 'get_window_state'
      ? args.display_only === true ? Promise.resolve(captureResult()) : new Promise(resolve => { finishCapture = resolve; })
        : new Promise(resolve => { finishInput = resolve; }));
    const source = createComputerCaptureSource({ sessionId: 'session', target, executablePath: '/managed/native-driver' });
    let observing: ReturnType<typeof source.observe> | undefined;
    try {
      observing = source.observe();
      await vi.waitFor(() => expect(finishCapture).toBeDefined());
      expect(source.status()).toMatchObject({ activity: { kind: 'capture' } });
      const result = captureResult();
      finishCapture?.({ ...result, structuredContent: { ...result.structuredContent,
        elements: [{ element_index: 0, role: 'button', label: 'Sign in', value: 'private-value', frame: { x: 20, y: 60, w: 40, h: 30 } }] } });
      const capture = await observing;
      expect(source.status()).not.toHaveProperty('activity');
      const clicking = source.input(capture.captureId, { kind: 'click', x: 30, y: 15 }, 'agent');
      await vi.waitFor(() => expect(finishInput).toBeDefined());
      expect(source.status()).toMatchObject({ activity: { kind: 'click', targetLabel: 'Sign in' },
        activeTarget: { x: 0.15, y: 0.15, width: 0.1, height: 0.1, label: 'Sign in' } });
      expect(JSON.stringify(source.status())).not.toContain('private-value');
      finishInput?.({ structuredContent: { effect: 'unverifiable' } });
      expect(await clicking).toMatchObject({ status: 'dispatched', targetLabel: 'Sign in' });
      expect(source.status()).not.toHaveProperty('activity');
      expect(source.status()).not.toHaveProperty('activeTarget');
    } finally {
      finishCapture?.(captureResult());
      finishInput?.({ structuredContent: { effect: 'unverifiable' } });
      await observing?.catch(() => undefined);
      await source.close();
    }
  });
  it('redacts clicked names and never guesses keyboard focus or publishes typed input', async () => {
    const finishInput: { resolve?: (value: unknown) => void } = {};
    const readFinishInput = () => finishInput.resolve;
    const result = captureResult();
    native.call.mockImplementation(({ name }) => name === 'get_window_state' ? Promise.resolve({ ...result, structuredContent: {
      ...result.structuredContent, elements: [{ element_index: 0, role: 'entry',
        label: 'Open https://example.com/?token=secret', value: 'private-value', frame: { x: 20, y: 60, w: 40, h: 30 } }],
    } }) : new Promise(resolve => { finishInput.resolve = resolve; }));
    const source = createComputerCaptureSource({ sessionId: 'session', target, executablePath: '/managed/native-driver' });
    try {
      let capture = await source.observe();
      const clicking = source.input(capture.captureId, { kind: 'click', x: 30, y: 15 }, 'agent');
      await vi.waitFor(() => expect(finishInput.resolve).toBeDefined());
      expect(source.status()).toMatchObject({ activity: { kind: 'click' }, activeTarget: { width: 0.1 } });
      expect(JSON.stringify(source.status())).not.toContain('secret');
      readFinishInput()?.({ structuredContent: { effect: 'unverifiable' } });
      expect(JSON.stringify(await clicking)).not.toContain('secret');
      finishInput.resolve = undefined;
      capture = await source.observe();
      const typing = source.input(capture.captureId, { kind: 'type', text: 'typed-password' }, 'agent');
      await vi.waitFor(() => expect(finishInput.resolve).toBeDefined());
      expect(source.status()).toMatchObject({ activity: { kind: 'type' } });
      expect(source.status()).not.toHaveProperty('activeTarget');
      expect(source.status().activity).not.toHaveProperty('targetLabel');
      expect(JSON.stringify(source.status())).not.toContain('typed-password');
      readFinishInput()?.({ structuredContent: { effect: 'unverifiable' } });
      expect(await typing).not.toHaveProperty('targetLabel');
    } finally { readFinishInput()?.({ structuredContent: { effect: 'unverifiable' } }); await source.close(); }
  });
  it('omits an editable value masquerading as its accessible name', async () => {
    let finishInput: ((value: unknown) => void) | undefined;
    const result = captureResult();
    native.call.mockImplementation(({ name }) => name === 'get_window_state' ? Promise.resolve({ ...result, structuredContent: {
      ...result.structuredContent, elements: [{ element_index: 0, role: 'password_text',
        label: 'private-password', value: 'private-password', frame: { x: 20, y: 60, w: 40, h: 30 } }],
    } }) : new Promise(resolve => { finishInput = resolve; }));
    const source = createComputerCaptureSource({ sessionId: 'session', target, executablePath: '/managed/native-driver' });
    try {
      const capture = await source.observe();
      const clicking = source.input(capture.captureId, { kind: 'click', x: 30, y: 15 }, 'agent');
      await vi.waitFor(() => expect(finishInput).toBeDefined());
      expect(source.status()).toMatchObject({ activity: { kind: 'click' }, activeTarget: { width: 0.1 } });
      expect(JSON.stringify(source.status())).not.toContain('private-password');
      finishInput?.({ structuredContent: { effect: 'unverifiable' } });
      expect(await clicking).not.toHaveProperty('targetLabel');
    } finally { finishInput?.({ structuredContent: { effect: 'unverifiable' } }); await source.close(); }
  });
  it('uses host display facts for an explicitly created agent selection approval', async () => {
    native.call.mockImplementation(async ({ name }) => name === 'list_windows'
      ? { structuredContent: { windows: [] } } : { structuredContent: {} });
    const routes = createComputerRoutes({ machineId: 'machine', machineDisplayName: 'Workstation',
      registry: createMachineLiveStreamCaptureRegistry(), executablePath: '/managed/native-driver', defaultDisplayId: ':73' });
    let stored: ApprovalRequest | undefined;
    const harness = createCliActionExecutorHarness({ token: 'token', sessionId: 'session', mode: 'plain', ctx: null,
      // 62e7ae8da3fa / 2d29685e1f47: admission reads the bound Session approval profile.
      rawSession: createSessionRecordFixture({ id: 'session', encryptionMode: 'plain',
        metadata: JSON.stringify(createTestMetadata({ machineId: 'machine' })) }),
    }, {
      runtimeActionExecute: createDaemonRuntimeActionExecutor({ env: {}, resolveRouteOwners: () => ({ computer: routes }),
        resolveServerFeaturesSnapshot: () => ({ status: 'ready', features: FeaturesResponseSchema.parse({}) }) }),
      approvalsCreate: async ({ request }) => { stored = request; return { artifactId: 'explicit-approval' }; },
    });
    try {
      expect(await harness.executor.execute('approval.request.create', { actionId: 'computer.target.select',
        actionArgs: { machineId: 'machine', requestedTarget: 'Requested app' }, summary: 'Choose app',
        createdBy: { surface: 'mcp' }, preview: { computerApprovalDisplay: { machineDisplayName: 'Forged' } },
      }, { authority: 'account_automation', surface: 'agent', defaultSessionId: 'session', serverId: 'home', actionRequestId: 'explicit-select' }))
        .toMatchObject({ ok: true });
      expect(stored, JSON.stringify(stored)).toMatchObject({ preview: { computerApprovalDisplay: {
        machineDisplayName: 'Workstation', requiresTargetSelection: true,
      } } });
    } finally { await routes.dispose(); }
  });
  it.each([
    { name: 'as suggested', windowId: 123, access: 'use' as const },
    { name: 'with an edited window', windowId: 456, access: 'use' as const },
    { name: 'with downgraded access', windowId: 123, access: 'see' as const },
    { name: 'outside the user-side target list', windowId: 999, access: 'use' as const },
  ])('stores the human selection $name from the deferred approval, preserving the agent origin and suggestion', async ({ windowId, access }) => {
    const chosen = { ...target, windowId };
    native.call.mockImplementation(async ({ name }) => name === 'list_windows' ? { structuredContent: {
      windows: [{ pid: target.pid, window_id: target.windowId, title: 'Requested app' },
        { pid: target.pid, window_id: 456, title: 'Chosen app' }],
    } } : name === 'get_window_state' ? captureResult() : { structuredContent: {} });
    const registry = createMachineLiveStreamCaptureRegistry();
    const routes = createComputerRoutes({ machineId: 'machine', machineDisplayName: 'Workstation', registry,
      executablePath: '/managed/native-driver', defaultDisplayId: ':73' });
    let stored: ApprovalRequest | undefined;
    const updates: ApprovalRequest[] = [];

    const harness = createCliActionExecutorHarness({ token: 'token', sessionId: 'session', mode: 'plain', ctx: null,
      // 62e7ae8da3fa / 2d29685e1f47: admission reads the bound Session approval profile.
      rawSession: createSessionRecordFixture({ id: 'session', encryptionMode: 'plain',
        metadata: JSON.stringify(createTestMetadata({ machineId: 'machine' })) }),
    }, {
      runtimeActionExecute: createDaemonRuntimeActionExecutor({ env: {}, resolveRouteOwners: () => ({ computer: routes }),
        resolveServerFeaturesSnapshot: () => ({ status: 'ready', features: FeaturesResponseSchema.parse({}) }) }),
      approvalsCreate: async ({ request }) => { stored = request; return { artifactId: 'selection-approval' }; },
      approvalsGet: async () => stored ?? null,
      approvalsUpdate: async ({ request }) => {
        if (!stored) throw new Error('Missing persisted approval');
        const transition = decideApprovalRequestTransition(stored, request);
        if (!transition.ok) return transition;
        stored = request;
        updates.push(request);
        return { ok: true };
      },
      isApprovalExecutionOriginCurrent: async () => true,
    });
    const controller = new AbortController();
    const context = { authority: 'account_automation' as const, surface: 'agent' as const, defaultSessionId: 'session',
      serverId: 'home', actionRequestId: 'select-request', actionsSettings: ActionsSettingsV1Schema.parse({ v: 1 }), signal: controller.signal };
    const selecting = harness.executor.execute('computer.target.select', {
      machineId: 'machine', target, access: 'use', requestedTarget: 'Requested app',
    }, context);
    try {
      // 651bc122d9e7: the durable Agent request returns before the person's deferred choice.
      expect(await selecting).toMatchObject({ ok: true, result: {
        kind: 'approval_request_created', artifactId: 'selection-approval', actionId: 'computer.target.select',
      } });
      expect(stored).toMatchObject({ actionArgs: { requestedTarget: 'Requested app' },
        preview: { computerApprovalDisplay: { machineDisplayName: 'Workstation', requiresTargetSelection: true } } });
      expect(await harness.executor.execute('approval.request.decide', {
        artifactId: 'selection-approval', decision: 'approve', narrowedInput: {
          machineId: 'machine', target: chosen, access: 'use', requestedTarget: 'Requested app',
        },
      }, context)).toMatchObject({ ok: false, errorCode: 'present_user_required' });
      expect(stored?.status).toBe('open');
      expect(registry.list()).toHaveLength(0);
      const decided = await harness.executor.execute('approval.request.decide', {
        artifactId: 'selection-approval', decision: 'approve', narrowedInput: {
          machineId: 'machine', target: chosen, access, requestedTarget: 'Requested app',
        },
      }, { ...context, surface: 'ui', authority: 'present_user' });
      if (windowId === 999) {
        expect(decided).toMatchObject({ ok: false, errorCode: 'computer_target_not_available' });
        expect(stored?.status).toBe('open');
        expect(registry.list()).toHaveLength(0);
        return;
      }
      expect(decided, JSON.stringify(decided)).toMatchObject({ ok: true, result: { status: 'executed' } });
      expect(registry.list()[0]?.computer?.target).toEqual(chosen);
      expect(registry.list()[0]?.computer?.access).toBe(access);
      expect(registry.list()[0]?.computer?.consentGranted()).toBe(true);
      expect(stored).toMatchObject({ executionOriginV1: { authority: 'account_automation' } });
      expect(updates).toEqual(expect.arrayContaining([expect.objectContaining({ status: 'approved',
        actionArgs: expect.objectContaining({ target, access: 'use', requestedTarget: 'Requested app' }),
        decision: expect.objectContaining({ authority: 'present_user',
          narrowedInput: expect.objectContaining({ target: chosen, access, requestedTarget: 'Requested app' }) }),
      })]));
      expect(stored).toMatchObject({ status: 'executed', actionArgs: { access: 'use' },
        decision: { narrowedInput: { access } } });
      expect(stored?.actionArgs).not.toHaveProperty('target');
      expect(stored?.actionArgs).not.toHaveProperty('sourceId');
      expect(stored?.decision?.narrowedInput).not.toHaveProperty('target');
    } finally { controller.abort(); await selecting.catch(() => undefined); await routes.dispose(); }
  });
  it.each(['computer.targets.list', 'computer.target.select', 'computer.control.interrupt', 'computer.control.handBack'] as const)(
    'routes agent %s through approval and the real native owner without human authority', async actionId => {
      native.call.mockImplementation(async ({ name }) => name === 'list_windows' ? { structuredContent: {
        windows: [{ pid: target.pid, window_id: target.windowId, title: 'Fixture' }],
      } } : name === 'get_window_state' ? captureResult() : { structuredContent: {} });
      const registry = createMachineLiveStreamCaptureRegistry();
      const routes = createComputerRoutes({ machineId: 'machine', machineDisplayName: 'Workstation', registry,
        executablePath: '/managed/native-driver', defaultDisplayId: ':73' });
      const runtimeActionExecute = createDaemonRuntimeActionExecutor({ env: {}, resolveRouteOwners: () => ({ computer: routes }),
        resolveServerFeaturesSnapshot: () => ({ status: 'ready', features: FeaturesResponseSchema.parse({}) }) });
      let requested: ApprovalRequest | undefined;
      const harness = createCliActionExecutorHarness({ token: 'token', sessionId: 'session', mode: 'plain', ctx: null,
        // 62e7ae8da3fa / 2d29685e1f47: admission reads the bound Session approval profile.
        rawSession: createSessionRecordFixture({ id: 'session', encryptionMode: 'plain',
          metadata: JSON.stringify(createTestMetadata({ machineId: 'machine' })) }),
      }, {
        runtimeActionExecute,
        approvalsCreate: async ({ request }) => { requested = request; return { artifactId: 'approval' }; },
        approvalsGet: async () => requested ?? null,
        approvalsUpdate: async ({ request }) => {
          if (!requested) throw new Error('Missing persisted Computer approval');
          const transition = decideApprovalRequestTransition(requested, request);
          if (!transition.ok) return transition;
          requested = request;
          return { ok: true };
        },
        isApprovalExecutionOriginCurrent: async () => true,
      });
      const context = { authority: 'account_automation' as const, surface: 'agent' as const,
        defaultSessionId: 'session', serverId: 'home', actionRequestId: `request:${actionId}`,
        actionsSettings: ActionsSettingsV1Schema.parse({ v: 1 }) };
      const args = actionId === 'computer.target.select' ? { machineId: 'machine', requestedTarget: 'Fixture' }
        : actionId === 'computer.targets.list' ? { machineId: 'machine', displayId: ':73' } : { machineId: 'machine' };
      const decide = (decision: 'approve' | 'reject') => harness.executor.execute('approval.request.decide', {
        artifactId: 'approval', decision,
      }, { ...context, authority: 'present_user', surface: 'ui' });
      const ask = async () => {
        // 651bc122d9e7: durable Agent requests return an Artifact; only a retained host invocation blocks.
        const result = await harness.executor.execute(actionId, args, context);
        expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { kind: 'approval_request_created', artifactId: 'approval' } });
        expect(requested).toMatchObject({ status: 'open' });
      };
      try {
        if (actionId === 'computer.control.interrupt' || actionId === 'computer.control.handBack') {
          await routes.dispatch('computer.target.select', { machineId: 'machine', target }, { authority: 'present_user', defaultSessionId: 'session' });
        }
        const before = registry.list()[0]?.computer?.status();
        const listedBefore = native.tools.filter(tool => tool.name === 'list_windows').length;
        await ask();
        expect(native.tools.filter(tool => tool.name === 'list_windows')).toHaveLength(listedBefore);
        expect(registry.list()[0]?.computer?.status()).toEqual(before);
        expect(await decide('reject')).toMatchObject({ ok: true, result: { status: 'rejected' } });
        expect(requested).toMatchObject({ status: 'rejected' });
        expect(native.tools.filter(tool => tool.name === 'list_windows')).toHaveLength(listedBefore);
        expect(registry.list()[0]?.computer?.status()).toEqual(before);
        expect(requested).toMatchObject({ actionId, executionOriginV1: { authority: 'account_automation' } });
        await ask();
        const approved = await decide('approve');
        expect(approved, JSON.stringify(approved)).toMatchObject({ ok: true, result: { status: 'executed' } });
        expect(requested).toMatchObject({ status: 'executed' });
        if (actionId === 'computer.targets.list') expect(native.tools.filter(tool => tool.name === 'list_windows').length).toBeGreaterThan(listedBefore);
        if (actionId === 'computer.target.select') expect(registry.list()[0]?.computer?.target).toEqual(target);
        if (actionId === 'computer.control.interrupt') expect(registry.list()[0]?.computer?.status().controller).toBe('human');
        if (actionId === 'computer.control.handBack') {
          const source = registry.list()[0]?.computer;
          if (!source) throw new Error('Missing target');
          const observed = await source.observe();
          await source.interrupt();
          await ask();
          expect(await decide('approve')).toMatchObject({ ok: true, result: { status: 'executed' } });
          expect(await source.input(observed.captureId, { kind: 'press', key: 'Return' }, 'agent')).toMatchObject({ status: 'failed', code: 'observation_required' });
        }
        requested = undefined;
        const waived = await harness.executor.execute(actionId, args, { ...context,
          actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { [actionId]: ['agent'] } }),
        });
        expect(waived).toMatchObject({ ok: true });
        if (actionId === 'computer.targets.list') expect(waived).toMatchObject({ result: { targets: [{ target, title: 'Fixture' }] } });
        expect(requested).toBeUndefined();
        // Only the person's approval of the window itself is their yes to the agent's first look or click.
        if (actionId !== 'computer.targets.list') expect(registry.list()[0]?.computer?.consentGranted()).toBe(actionId === 'computer.target.select');
      } finally { await routes.dispose(); }
    });

  it('refuses cross-session selection of the same physical target, including concurrent selection', async () => {
    let releaseInput: (() => void) | undefined;
    let closing: Promise<void> | undefined;
    native.call.mockImplementation(async ({ name }) => name === 'list_windows' ? { structuredContent: {
      windows: [{ pid: target.pid, window_id: target.windowId, title: 'Fixture' }],
    } } : name === 'get_window_state' ? captureResult() : name === 'get_screen_size'
      ? { structuredContent: {} } : new Promise(resolve => {
      releaseInput = () => resolve({ structuredContent: { effect: 'unverifiable' } });
    }));
    const registry = createMachineLiveStreamCaptureRegistry();
    const routes = createComputerRoutes({ machineId: 'machine', registry, executablePath: '/managed/native-driver', defaultDisplayId: target.displayId });
    const select = (sessionId: string) => routes.dispatch('computer.target.select', { machineId: 'machine', target },
      { authority: 'present_user', defaultSessionId: sessionId });
    try {
      const results = await Promise.all([select('session-a'), select('session-b')]);
      expect(results, JSON.stringify({ transports: native.instances.map(instance => instance.parameters), tools: native.tools })).toEqual(expect.arrayContaining([
        expect.objectContaining({ selectedTarget: target, consentGranted: false }),
        expect.objectContaining({ ok: false, errorCode: 'computer_target_in_use' }),
      ]));
      expect(registry.list()).toHaveLength(1);
      const owner = registry.list()[0]?.computer;
      if (!owner || owner.sourceIdentity.kind !== 'session') throw new Error('Missing selected Session target owner');
      const otherSession = owner.sourceIdentity.sessionId === 'session-a' ? 'session-b' : 'session-a';
      expect(await routes.dispatch('computer.target.get', { machineId: 'machine' },
        { authority: 'account_automation', defaultSessionId: otherSession }))
        .toMatchObject({ consentGranted: false, approvalDisplay: { requiresTargetSelection: true } });
      const observation = await owner.observe();
      const pendingInput = owner.input(observation.captureId, { kind: 'click', x: 1, y: 1 }, 'agent');
      await vi.waitFor(() => expect(releaseInput).toBeDefined());
      closing = routes.closeSession(owner.sourceIdentity.sessionId);
      expect(await select(otherSession)).toMatchObject({ ok: false, errorCode: 'computer_target_in_use' });
      releaseInput?.();
      await pendingInput;
      await closing;
      expect(await select(otherSession)).toMatchObject({ selectedTarget: target, consentGranted: false });
    } finally { releaseInput?.(); await closing; await routes.dispose(); }
  });

  it('resumes uncapped native capture after an admitted relay viewer acknowledgement', async () => {
    vi.useFakeTimers();
    native.call.mockImplementation(async () => captureResult());
    const source = createComputerCaptureSource({ sessionId: 'session', target, executablePath: '/managed/native-driver' });
    const envelopes: MachineLiveStreamRelayEnvelopeV1[] = [];
    const now = Date.now();
    const relay = createMachineLiveStreamRelayTerminator({ machineId: 'machine_source', captureAdapter: source.adapter,
      nowMs: () => Date.now(), emitEnvelope: envelope => envelopes.push(envelope) });
    const receivedFrames = () => envelopes.flatMap(envelope => envelope.message.kind === 'frame' ? [envelope.message.frame] : []);
    const receivedImages = () => receivedFrames().filter(frame => frame.payloadKind === 'image_keyframe');
    try {
      const started = await relay.start({ v: 1, streamId: 'stream', streamFamily: 'screen', routeKind: 'server_relay',
        sourceMachineId: 'machine_source', targetMachineId: 'machine_target', codecId: 'image.frame.v1',
        authorization: { payload: { v: 1, grantId: 'grant', accountId: 'account', sourceMachineId: 'machine_source',
          targetMachineId: 'machine_target', flowKind: 'live_stream', routeKind: 'server_relay', streamId: 'stream',
          streamFamily: 'screen', codecId: 'image.frame.v1', iat: now, exp: now + 60_000, aud: 'happier-live-stream-relay-authorization' },
          signature: { keyId: 'key', alg: 'Ed25519', valueBase64Url: 'AbCdEf012_-' } },
      });
      if (!started.ok) throw new Error(started.reasonCode);
      await vi.advanceTimersByTimeAsync(25);
      expect(receivedImages()).toMatchObject([{ payloadBase64: png }]);
      const metadata = receivedFrames().filter(frame => frame.payloadKind === 'metadata');
      expect(metadata).toHaveLength(1);
      expect(JSON.parse(Buffer.from(metadata[0].payloadBase64, 'base64').toString('utf8'))).toMatchObject({ target, sourceId: source.sourceId });
      const captureCount = native.tools.filter(tool => tool.name === 'get_window_state').length;
      expect(captureCount).toBe(1);
      expect(relay.applyControl({ v: 1, sourceMachineId: 'machine_source', targetMachineId: 'machine_target',
        message: { kind: 'control', control: { v: 1, streamId: 'stream', kind: 'ack', nextSequence: receivedFrames().at(-1)!.sequence + 1, windowFrames: 1 } } }))
        .toEqual({ ok: true });
      await vi.advanceTimersByTimeAsync(25);
      expect(receivedImages()).toMatchObject([{ payloadBase64: png }, { payloadBase64: png }]);
      expect(native.tools.filter(tool => tool.name === 'get_window_state')).toHaveLength(captureCount + 1);
    } finally { await relay.dispose(); await source.close(); }
  });

  it('paces an uncapped start by viewer credit and ack without continued native polling', async () => {
    vi.useFakeTimers();
    native.call.mockImplementation(async () => captureResult());
    const source = createComputerCaptureSource({ sessionId: 'session', target, executablePath: '/managed/native-driver' });
    const frames: MachineLiveStreamFrameV1[] = [];
    const caps = { maxFrameBytes: 100_000 };
    const pump = startMachineLiveStreamFramePump({ streamId: 'stream', caps, startedAtMs: Date.now(), nowMs: () => Date.now(),
      emitFrame: frame => frames.push(frame), emitReceipt() {} });
    pump.applyControl({ v: 1, streamId: 'stream', kind: 'ack', nextSequence: 1, windowFrames: 0 });
    try {
      const stream = await source.adapter.start({ streamId: 'stream', streamFamily: 'screen', sourceMachineId: 'machine', targetMachineId: 'machine',
        caps, startRequest: { v: 1, streamId: 'stream', streamFamily: 'screen', sourceId: source.sourceId,
          routeKind: 'loopback_direct', sourceMachineId: 'machine', targetMachineId: 'machine', codecId: 'image.frame.v1', ...caps },
        startedAtMs: Date.now(), expiresAtMs: Number.POSITIVE_INFINITY, nowMs: () => Date.now(),
        offerFrame: pump.offerFrame, applyControl: pump.applyControl, emitReceipt() {} });
      if (!stream.ok) throw new Error(stream.reasonCode);
      await vi.advanceTimersByTimeAsync(25);
      expect(native.tools.filter(tool => tool.name === 'get_window_state')).toHaveLength(1);
      expect(frames).toHaveLength(0);
      const ack = { v: 1 as const, streamId: 'stream', kind: 'ack' as const, nextSequence: 1, windowFrames: 1 };
      expect(pump.applyControl(ack)).toEqual({ ok: true });
      expect(stream.session.applyControl?.(ack)).toEqual({ ok: true });
      await vi.advanceTimersByTimeAsync(25);
      expect(frames).toHaveLength(1);
      expect(native.tools.filter(tool => tool.name === 'get_window_state')).toHaveLength(2);
      await stream.session.stop();
    } finally { await source.close(); }
  });

  it('stops type admission when takeover aborts during the read-only geometry check', async () => {
    let finish: ((value: unknown) => void) | undefined;
    let observations = 0;
    native.call.mockImplementation(({ name }) => {
      if (name === 'get_window_state' && observations++ === 0) return Promise.resolve(captureResult());
      if (name === 'get_window_state') return new Promise(resolve => { finish = resolve; });
      return Promise.resolve({ content: [], structuredContent: { effect: 'unverifiable' } });
    });
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/cua-driver' });
    try {
      const observation = await driver.capture(target);
      const controller = new AbortController();
      const pending = driver.input(target, observation.captureId, { kind: 'type', text: 'stop before dispatch' }, { signal: controller.signal });
      await vi.waitFor(() => expect(finish).toBeDefined());
      controller.abort();
      finish?.(captureResult());
      expect(await pending).toEqual({ status: 'interrupted', completion: 'known' });
      expect(native.tools.filter(tool => tool.name === 'type_text' || tool.name === 'press_key')).toHaveLength(0);
    } finally { await driver.close(); }
  });

  it('replaces previous model binding when a new observation is captured', async () => {
    let next = 0;
    native.call.mockImplementation(async ({ name }) => {
      if (name !== 'get_window_state') return { content: [], structuredContent: { effect: 'unverifiable' } };
      const result = captureResult();
      return { ...result, structuredContent: { ...result.structuredContent, capture_id: `capture-${next++}` } };
    });
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/cua-driver' });
    try {
      const previous = await driver.capture(target);
      const current = await driver.capture(target);
      expect(await driver.input(target, previous.captureId, { kind: 'click', x: 1, y: 1 })).toEqual({ status: 'failed', code: 'stale_capture' });
      expect(await driver.input(target, current.captureId, { kind: 'click', x: 1, y: 1 })).toEqual({ status: 'dispatched' });
    } finally { await driver.close(); }
  });

  it('inherits X11 authentication and the accessibility bus for the explicitly selected display', async () => {
    vi.stubEnv('XAUTHORITY', '/fixture/xauth');
    vi.stubEnv('DBUS_SESSION_BUS_ADDRESS', 'unix:path=/fixture/bus');
    vi.stubEnv('XDG_RUNTIME_DIR', '/fixture/runtime');
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/cua-driver' });
    try {
      expect(native.instances[0]?.parameters.env).toMatchObject({ DISPLAY: ':73', XAUTHORITY: '/fixture/xauth',
        DBUS_SESSION_BUS_ADDRESS: 'unix:path=/fixture/bus', XDG_RUNTIME_DIR: '/fixture/runtime' });
    } finally { await driver.close(); }
  });


  it('keeps model capture actionable while viewer frames use a read-only process and closes both', async () => {
    const processTokens = new Map<object, string[]>();
    let nextCapture = 0;
    native.call.mockImplementation(async ({ name, arguments: args }, process: object) => {
      const tokens = processTokens.get(process) ?? [];
      processTokens.set(process, tokens);
      if (name === 'get_window_state') {
        const token = `capture-${nextCapture++}`;
        tokens.push(token);
        // The pinned driver's actual capture registry retains at most 32 tokens.
        if (tokens.length > 32) tokens.shift();
        const result = captureResult();
        return { ...result, structuredContent: { ...result.structuredContent, capture_id: token } };
      }
      if (name === 'click' && tokens.includes(args.capture_id)) return { content: [], structuredContent: { effect: 'unverifiable', route: 'synthetic_events' } };
      return { isError: true, content: [], structuredContent: { effect: 'refused', error: { code: 'capture_action_refused' } } };
    });
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/cua-driver' });
    const observation = await driver.capture(target);
    for (let index = 0; index < 33; index++) {
      const frame = await driver.captureFrame(target);
      expect(frame.png).toEqual(observation.png);
    }
    expect(await driver.input(target, observation.captureId, { kind: 'click', x: 1, y: 1 })).toEqual({ status: 'dispatched' });
    expect(native.instances).toHaveLength(2);
    await driver.close();
    for (const process of native.instances) expect(process.close).toHaveBeenCalledOnce();
  });

  it('binds image geometry to the selected target and delegates capture coordinates exactly once', async () => {
    native.call.mockImplementation(async ({ name }) => name === 'get_window_state' ? captureResult() : {
      content: [], structuredContent: { effect: 'unverifiable', route: 'synthetic_events' },
    });
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/cua-driver' });
    try {
      const capture = await driver.capture(target);
      expect(capture.png).toEqual(Buffer.from(png, 'base64'));
      expect(capture.geometry).toEqual({ captureWidth: 200, captureHeight: 100, nativeWidth: 400, nativeHeight: 300,
        originX: -20, originY: 30, scaleX: 2, scaleY: 3, crop: { x: 0, y: 0, width: 400, height: 300 } });
      expect(capture.accessibility).toMatchObject({ complete: false, degradedReason: 'x11_property_fallback_partial',
        nodes: [{ id: '0', role: 'button', name: 'Apply', bounds: { x: 2, y: 3, width: 20, height: 10 } }] });
      expect(await driver.input(target, capture.captureId, { kind: 'click', x: 50, y: 25 })).toEqual({ status: 'dispatched' });
      expect(native.tools.at(-1)).toEqual({ name: 'click', arguments: { pid: 42, window_id: 123, capture_id: 'capture-1', x: 50, y: 25, delivery_mode: 'background', button: 'left' } });
      expect(native.instances[0]?.parameters).toMatchObject({ command: '/managed/cua-driver', args: ['mcp', '--direct', '--embedded', '--no-overlay'], env: { DISPLAY: ':73', CUA_DRIVER_RS_TELEMETRY_ENABLED: 'false' } });
      expect(await driver.input(target, capture.captureId, { kind: 'click', x: 50, y: 25 })).toEqual({ status: 'failed', code: 'stale_capture' });
    } finally { await driver.close(); }
  });

  it('refuses foreign displays, unknown desktop capture permission and changed capture identities', async () => {
    native.call.mockResolvedValue(captureResult());
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/cua-driver' });
    try {
      await expect(driver.capture({ ...target, displayId: ':74' })).rejects.toMatchObject({ code: 'target_mismatch' });
      await expect(driver.capture({ kind: 'display', displayId: ':73' })).rejects.toMatchObject({ code: 'capture_permission_unknown' });
      const capture = await driver.capture(target);
      expect(await driver.input({ ...target, windowId: 124 }, capture.captureId, { kind: 'click', x: 1, y: 1 })).toEqual({ status: 'failed', code: 'stale_capture' });
      expect(native.tools.filter(x => x.name === 'click')).toHaveLength(0);
    } finally { await driver.close(); }
  });

  it('waits for native input settlement when closing and quarantines a lost reply without retry', async () => {
    let finish: ((value: unknown) => void) | undefined;
    native.call.mockImplementation(({ name }) => name === 'get_window_state' ? Promise.resolve(captureResult()) : new Promise(resolve => { finish = resolve; }));
    const driver = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/cua-driver' });
    const capture = await driver.capture(target);
    const input = driver.input(target, capture.captureId, { kind: 'click', x: 1, y: 1 });
    await vi.waitFor(() => expect(finish).toBeDefined());
    const close = driver.close();
    await Promise.resolve();
    expect(native.instances[0]?.close).not.toHaveBeenCalled();
    finish?.({ content: [], structuredContent: { effect: 'unverifiable', route: 'synthetic_events' } });
    expect(await input).toEqual({ status: 'dispatched' });
    await close;

    native.call.mockImplementation(({ name }) => name === 'get_window_state' ? Promise.resolve(captureResult()) : new Promise(() => {}));
    const second = await createManagedComputerDriver({ displayId: ':73', executablePath: '/managed/cua-driver' });
    const latest = await second.capture(target);
    const lost = second.input(target, latest.captureId, { kind: 'click', x: 1, y: 1 });
    await vi.waitFor(() => expect(native.tools.filter(x => x.name === 'click')).toHaveLength(2));
    native.instances[1]?.onclose?.();
    expect(await lost).toEqual({ status: 'interrupted', completion: 'unknown' });
    expect(await second.input(target, latest.captureId, { kind: 'click', x: 1, y: 1 })).toEqual({ status: 'failed', code: 'driver_unavailable' });
    await second.close();
  });
});
