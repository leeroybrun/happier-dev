import { describe, it, expect } from 'vitest';
import {
    compareVersions,
    getVersionSupportState,
    isVersionSupported,
    parseVersion,
    MINIMUM_CLI_BACKEND_TARGET_SPAWN_VERSION,
    MINIMUM_CLI_SESSION_USER_MESSAGE_RPC_VERSION,
    MINIMUM_CLI_VERSION,
} from './versionUtils';

describe('versionUtils', () => {
    describe('compareVersions', () => {
        it('should correctly compare versions', () => {
            expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
            expect(compareVersions('1.0.0', '1.0.1')).toBe(-1);
            expect(compareVersions('1.0.1', '1.0.0')).toBe(1);
            expect(compareVersions('2.0.0', '1.9.9')).toBe(1);
            expect(compareVersions('1.9.9', '2.0.0')).toBe(-1);
        });

        it('rejects unsupported prerelease channels', () => {
            expect(() => compareVersions('0.10.0-1', '0.10.0')).toThrow();
            expect(() => compareVersions('0.10.0-beta', '0.10.0')).toThrow();
            expect(() => compareVersions('0.10.1-1', '0.10.0')).toThrow();
        });

        it('orders dev and preview versions using their numeric suffixes', () => {
            expect(compareVersions('0.1.0-dev.5', '0.1.0-dev.4')).toBe(1);
            expect(compareVersions('0.1.0-preview.1', '0.1.0-dev.99')).toBe(1);
            expect(compareVersions('0.1.0-dev.0', '0.0.9')).toBe(1);
            expect(compareVersions('0.1.0', '0.1.0-dev.0')).toBe(1);
            expect(compareVersions('0.1.0', '0.1.0-preview.2')).toBe(1);
        });

        it('should handle versions with different segment counts', () => {
            expect(compareVersions('1.0', '1.0.0')).toBe(0);
            expect(compareVersions('1', '1.0.0')).toBe(0);
            expect(compareVersions('1.1', '1.0.5')).toBe(1);
        });
    });

    describe('isVersionSupported', () => {
        it('should check if version meets minimum requirement', () => {
            expect(isVersionSupported('0.10.0', '0.10.0')).toBe(true);
            expect(isVersionSupported('0.10.1', '0.10.0')).toBe(true);
            expect(isVersionSupported('0.9.9', '0.10.0')).toBe(false);
            expect(isVersionSupported('1.0.0', '0.10.0')).toBe(true);
        });

        it.each(['0.2.28', '0.2.29', '0.2.29-dev.0', '0.2.29-alpha.1'])('requires an update for CLI %s', (version) => {
            expect(getVersionSupportState(version)).toBe('unsupported');
        });

        it.each(['0.3.0', '0.3.0-dev.1', '0.3.0-preview.1', '0.3.0-alpha.1'])(
            'does not require an update for CLI %s',
            (version) => {
                expect(getVersionSupportState(version)).toBe('supported');
            },
        );

        it('returns false for missing or invalid version input', () => {
            expect(isVersionSupported(undefined, '0.10.0')).toBe(false);
            expect(isVersionSupported('invalid', MINIMUM_CLI_VERSION)).toBe(false);
        });

        it('treats dev and preview builds as compatible with the legacy daemon compatibility gates', () => {
            expect(isVersionSupported('0.1.0-dev.5', MINIMUM_CLI_SESSION_USER_MESSAGE_RPC_VERSION)).toBe(true);
            expect(isVersionSupported('0.1.0-preview.2', MINIMUM_CLI_BACKEND_TARGET_SPAWN_VERSION)).toBe(true);
            expect(isVersionSupported('0.0.9', MINIMUM_CLI_BACKEND_TARGET_SPAWN_VERSION)).toBe(false);
        });
    });

    describe('getVersionSupportState', () => {
        it('distinguishes an opaque version from a proven unsupported version', () => {
            expect(getVersionSupportState('0.0.0-test')).toBe('unknown');
            expect(getVersionSupportState('custom-build', MINIMUM_CLI_VERSION)).toBe('unknown');
            expect(getVersionSupportState(undefined, MINIMUM_CLI_VERSION)).toBe('unknown');
            expect(getVersionSupportState('0.0.9', MINIMUM_CLI_VERSION)).toBe('unsupported');
            expect(getVersionSupportState('0.3.0', MINIMUM_CLI_VERSION)).toBe('supported');
        });
    });

    describe('parseVersion', () => {
        it('should parse valid version strings', () => {
            expect(parseVersion('1.2.3')).toEqual({ major: 1, minor: 2, patch: 3 });
            expect(parseVersion('0.10.0')).toEqual({ major: 0, minor: 10, patch: 0 });
            expect(parseVersion('0.10.0-1')).toEqual({ major: 0, minor: 10, patch: 0 });
        });

        it('should return null for invalid versions', () => {
            expect(parseVersion('invalid')).toBe(null);
            expect(parseVersion('')).toBe(null);
            expect(parseVersion('1.a.3')).toBe(null);
            expect(parseVersion('1.2')).toBe(null);
            expect(parseVersion('1.2.NaN')).toBe(null);
        });
    });
});
