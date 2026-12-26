import type { Readable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import type { createUsageHistoryEvidenceAdmission } from '@happier-dev/protocol/usage/usageHistoryRead';
import { createUsageSessionEvidenceStreamDecoder, type UsageSessionEvidenceResponse } from '@happier-dev/protocol/usage/usageSessionEvidence';

type Row = UsageSessionEvidenceResponse['results'][number];

/** Keep validated frames when transport ends before the rest of the selected Sessions. */
export async function readCliUsageEvidenceStream(input: {
    body: Readable;
    admission: ReturnType<typeof createUsageHistoryEvidenceAdmission>;
    onRequests(requests: UsageSessionEvidenceResponse['requests']): void;
    consume(row: Row): void | Promise<void>;
    signal?: AbortSignal;
    invalid(): Error;
}) {
    const { admission, signal, invalid } = input;
    const pending: Row[] = [];
    const decoder = createUsageSessionEvidenceStreamDecoder({
        onRequests: input.onRequests, onResult: row => { admission.row(row); pending.push(row); },
    });
    const text = new StringDecoder('utf8');
    const consumePending = async () => {
        for (const row of pending) {
            signal?.throwIfAborted();
            await input.consume(row);
        }
        pending.length = 0;
    };
    let reading = true;
    try {
        for await (const chunk of input.body) {
            reading = false;
            if (!Buffer.isBuffer(chunk)) throw invalid();
            try { decoder.write(text.write(chunk)); }
            finally { await consumePending(); }
            reading = true;
        }
    } catch (error) {
        signal?.throwIfAborted();
        if (!reading) throw error;
        return admission.interrupted(error);
    }
    try {
        decoder.write(text.end());
        decoder.finish();
    } catch {
        const error = invalid();
        const interruption = admission.interrupted(error);
        if (interruption) return interruption;
        throw error;
    } finally { await consumePending(); }
    return admission.interrupted(invalid());
}
