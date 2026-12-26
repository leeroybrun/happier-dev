import { describe, expect, it } from 'vitest';
import { PackedRows } from './packedRows';

describe('PackedRows', () => {
    it('shares one stored shape across independently varying Session and native conversation identities', () => {
        const rows = Array.from({ length: 64 }, (_, index) => ({
            id: `row-${index}`,
            sessionId: `session-${index % 8}`,
            accountingEvidence: {
                subject: { nativeSessionKey: `native-${Math.floor(index / 8)}`, linkedSessionId: `session-${index % 8}`, sourceRootKey: 'root' },
                accounting: { nativeSessionId: `agent-session-${Math.floor(index / 8)}`, path: 'native' },
            },
            metadata: { usageSum: { records: 6, replyKeys: `replies-${index}` } },
        }));
        const packed = new PackedRows<(typeof rows)[number]>();
        for (const row of rows) packed.add(row);

        expect(packed['shapeIndex'].size).toBe(1);
        expect(Array.from({ length: packed.length }, (_, index) => packed.read(index))).toEqual(rows);
    });
});
