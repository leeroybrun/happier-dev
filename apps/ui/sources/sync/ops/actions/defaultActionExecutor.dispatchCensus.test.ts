import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { listActionSpecsForSurface } from '@happier-dev/protocol/actions/actionSpecs';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { resolveActionExecutionFailureMessage } from './resolveActionExecutionFailureMessage';
import { isUiMachineOwnedAdmissionAction } from './executeMachineActionAtDaemon';

it('has a dispatch path for every UI-declared Action', () => {
    const repo = new URL('../../../../../../', import.meta.url);
    const loader = fileURLToPath(new URL('packages/cli-common/registerSourceRuntime.mjs', repo));
    const audit = fileURLToPath(new URL('./defaultActionExecutor.dispatchCensus.mjs', import.meta.url));
    const native = listActionSpecsForSurface('ui').filter(spec => {
        // Placement conditional on user input remains provisional here.
        if (!spec.executionPlacementForInput) return isUiMachineOwnedAdmissionAction(spec.id, {});
        const parsed = spec.inputSchema.safeParse({});
        return parsed.success && isUiMachineOwnedAdmissionAction(spec.id, parsed.data);
    }).map(spec => spec.id);
    const output = execFileSync(process.execPath, ['--conditions=happier-source', '--import', loader, audit, JSON.stringify(native)], {
        cwd: fileURLToPath(repo), encoding: 'utf8',
    });
    const { counts, missing } = JSON.parse(output);
    expect(missing, JSON.stringify(counts)).toEqual([]);
});

it('points App callers to a signed-in computer for Session notes', async () => {
    const executor = createActionExecutor({ sessionSendMessage: async () => {
        throw new Error('A note must not be sent as Agent input');
    } });
    const result = await executor.execute('session.message.send', { sessionId: 'session', kind: 'notice', message: 'A note' },
        { surface: 'ui', authority: 'present_user' });
    expect(result).toMatchObject({ ok: false, errorCode: 'unsupported_action' });
    expect(resolveActionExecutionFailureMessage(result, 'Request failed')).toContain('signed-in computer');
});
