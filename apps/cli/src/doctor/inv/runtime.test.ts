import { afterEach, describe, expect, it, vi } from 'vitest';

const {
  readSettingsMock,
  readStoredCredentialsMock,
  readAccountChangesCursorsMock,
  readServerProfileObservationsMock,
  readDaemonStatusSnapshotMock,
  readDoctorInstallationsMock,
  readDoctorServicesMock,
  readDoctorRelaysMock,
  readDoctorWarningsMock,
  daemonPostMock,
} = vi.hoisted(() => ({
  readSettingsMock: vi.fn(),
  readStoredCredentialsMock: vi.fn(),
  readAccountChangesCursorsMock: vi.fn(),
  readServerProfileObservationsMock: vi.fn(),
  readDaemonStatusSnapshotMock: vi.fn(),
  readDoctorInstallationsMock: vi.fn(),
  readDoctorServicesMock: vi.fn(),
  readDoctorRelaysMock: vi.fn(),
  readDoctorWarningsMock: vi.fn(),
  daemonPostMock: vi.fn(),
}));

vi.mock('@/persistence', () => ({
  readSettings: readSettingsMock,
  readStoredCredentials: readStoredCredentialsMock,
  readAccountChangesCursors: readAccountChangesCursorsMock,
  readServerProfileObservations: readServerProfileObservationsMock,
}));

vi.mock('@/daemon/statusSnapshot', () => ({
  readDaemonStatusSnapshot: readDaemonStatusSnapshotMock,
}));

vi.mock('@/daemon/controlHttp', () => ({
  daemonPost: daemonPostMock,
}));

vi.mock('./installs', () => ({
  readDoctorInstallations: readDoctorInstallationsMock,
}));

vi.mock('./services', () => ({
  readDoctorServices: readDoctorServicesMock,
}));

vi.mock('./relays', () => ({
  readDoctorRelays: readDoctorRelaysMock,
}));

vi.mock('./warnings', () => ({
  readDoctorWarnings: readDoctorWarningsMock,
}));

import { readDoctorRuntimeInventory } from './runtime';

describe('readDoctorRuntimeInventory', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('starts readDoctorWarnings and daemonPost(/doctor/vitals) concurrently when daemon is running', async () => {
    readSettingsMock.mockResolvedValue({ servers: {} });
    readStoredCredentialsMock.mockResolvedValue(null);
    readAccountChangesCursorsMock.mockResolvedValue(undefined);
    readServerProfileObservationsMock.mockResolvedValue(undefined);
    readDaemonStatusSnapshotMock.mockResolvedValue({ daemon: { running: true } });
    readDoctorInstallationsMock.mockResolvedValue([]);
    readDoctorServicesMock.mockResolvedValue([]);
    readDoctorRelaysMock.mockResolvedValue({ relays: [] });

    let warningsEntered!: () => void;
    const warningsStarted = new Promise<void>((resolve) => { warningsEntered = resolve; });
    let releaseWarnings!: () => void;
    const warningsGate = new Promise<void>((resolve) => { releaseWarnings = resolve; });

    readDoctorWarningsMock.mockImplementation(async () => {
      warningsEntered();
      await warningsGate;
      return [{ code: 'test', severity: 'warning', message: 'msg', repairCommands: [] }];
    });

    const vitalsPayload = {
      sample: null,
      attention: null,
      self: {
        sampledAt: 1000,
        rssBytes: 1024,
        heapUsedBytes: 512,
        heapTotalBytes: 1024,
        eventLoopBusyFraction: 0.01,
        activeHandleCount: 2,
      },
    };
    daemonPostMock.mockResolvedValue(vitalsPayload);

    const pending = readDoctorRuntimeInventory();
    await warningsStarted;
    await Promise.resolve();

    // Must already be started in parallel with readDoctorWarnings (not waiting for it to finish).
    expect(daemonPostMock).toHaveBeenCalledTimes(1);
    expect(daemonPostMock).toHaveBeenCalledWith('/doctor/vitals', {});

    releaseWarnings();
    const inventory = await pending;
    expect(inventory.warnings).toHaveLength(1);
    expect(inventory.resourceVitals).toEqual(vitalsPayload);
  });

  it('finishes its own files before it starts the Machine queries, which can block the program for longer than a file lock waits', async () => {
    readSettingsMock.mockResolvedValue({ servers: {} });
    readStoredCredentialsMock.mockResolvedValue(null);
    readAccountChangesCursorsMock.mockResolvedValue({});
    let releaseObservations!: (value: Record<string, never>) => void;
    readServerProfileObservationsMock.mockReturnValue(new Promise((resolve) => { releaseObservations = resolve; }));
    readDaemonStatusSnapshotMock.mockResolvedValue({ daemon: { running: false } });
    readDoctorInstallationsMock.mockResolvedValue([]);
    readDoctorServicesMock.mockResolvedValue([]);
    readDoctorRelaysMock.mockResolvedValue({ relays: [] });
    readDoctorWarningsMock.mockResolvedValue([]);

    const pending = readDoctorRuntimeInventory();
    await new Promise((resolve) => setImmediate(resolve));
    expect(readDoctorServicesMock).not.toHaveBeenCalled();
    expect(readDoctorRelaysMock).not.toHaveBeenCalled();

    releaseObservations({});
    await pending;
    expect(readDoctorServicesMock).toHaveBeenCalledTimes(1);
    expect(readDoctorRelaysMock).toHaveBeenCalledTimes(1);
  });

  it('skips daemonPost(/doctor/vitals) when daemon is not running', async () => {
    readSettingsMock.mockResolvedValue({ servers: {} });
    readStoredCredentialsMock.mockResolvedValue(null);
    readAccountChangesCursorsMock.mockResolvedValue(undefined);
    readServerProfileObservationsMock.mockResolvedValue(undefined);
    readDaemonStatusSnapshotMock.mockResolvedValue({ daemon: { running: false } });
    readDoctorInstallationsMock.mockResolvedValue([]);
    readDoctorServicesMock.mockResolvedValue([]);
    readDoctorRelaysMock.mockResolvedValue({ relays: [] });
    readDoctorWarningsMock.mockResolvedValue([]);

    const inventory = await readDoctorRuntimeInventory();
    expect(daemonPostMock).not.toHaveBeenCalled();
    expect(inventory.resourceVitals).toBeUndefined();
  });
});
