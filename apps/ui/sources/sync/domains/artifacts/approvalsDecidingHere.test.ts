import { describe, expect, it, vi } from 'vitest';

import { decideApprovalHere } from './approvalsDecidingHere';

describe('decideApprovalHere', () => {
    it('shares the first answer with a second press without dispatching it', async () => {
        let finish!: (value: boolean) => void;
        const first = decideApprovalHere('request-1', 'approve', () =>
            new Promise<boolean>(resolve => { finish = resolve; }));
        const secondAnswer = vi.fn(async () => true);

        const second = decideApprovalHere('request-1', 'approve', secondAnswer);
        await Promise.resolve();
        expect(secondAnswer).not.toHaveBeenCalled();

        finish(true);
        await expect(first).resolves.toBe(true);
        await expect(second).resolves.toBe(true);
        await expect(decideApprovalHere('request-1', 'approve', secondAnswer)).resolves.toBe(true);
        expect(secondAnswer).toHaveBeenCalledOnce();
    });

    it('can cancel while check consent is still settling', async () => {
        let finish!: (value: boolean) => void;
        const consent = decideApprovalHere('request-2', 'check_consent', () =>
            new Promise<boolean>(resolve => { finish = resolve; }));
        const cancel = vi.fn(async () => true);

        await expect(decideApprovalHere('request-2', 'cancel', cancel)).resolves.toBe(true);
        expect(cancel).toHaveBeenCalledOnce();
        finish(true);
        await expect(consent).resolves.toBe(true);
    });
});
