import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { readClaudeAssistantModelId } from '@happier-dev/plugin-sdk/agents';

import { isSafeClaudeJsonlPathSegment, resolveClaudeLogCompanionPath } from '../surfaces/sessions/external/files.js';

export async function readClaudeNativeChildJournalModel(
    transcriptPath: string,
    providerSessionId: string,
    taskId: string,
): Promise<string | null> {
    if (!isSafeClaudeJsonlPathSegment(providerSessionId) || !isSafeClaudeJsonlPathSegment(taskId)) return null;
    const companion = resolveClaudeLogCompanionPath(transcriptPath, providerSessionId);
    const input = createReadStream(join(companion, 'subagents', `agent-${taskId}.jsonl`));
    const lines = createInterface({ input, crlfDelay: Infinity });
    try {
        for await (const line of lines) {
            let row: unknown;
            try {
                row = JSON.parse(line);
            } catch {
                continue;
            }
            const modelId = readClaudeAssistantModelId(row);
            if (modelId) return modelId;
        }
    } catch {
        // Claude may have removed the journal or never produced an assistant record.
    } finally {
        lines.close();
        input.destroy();
    }
    return null;
}
