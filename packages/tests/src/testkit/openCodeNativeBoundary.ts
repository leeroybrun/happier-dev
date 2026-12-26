import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { writeExecutableShimSync } from '../../../../apps/cli/src/testkit/fs/executableShim';
import { OPENCODE_CONFIG_CONTENT_ENV_KEY, OPENCODE_PROVIDER_OWNED_ENV_KEYS } from '../../../../packages/plugins/opencode/src/agent/providerBinding/adapter';

/** Synthetic OpenCode V1 process for journeys that need the owned serve launch. */
export async function writeOpenCodeResponsesBoundary(directory: string, options?: {
  auditNativeSessions?: boolean;
  nativeReply?: { modelId: string; text: string };
  rateLimitedModelId?: string;
  rateLimitedPrompt?: string;
  /** Answers every message with its own words, streams them, and keeps the conversations in a file across restarts. */
  echo?: boolean;
  /** With `echo`: a message containing `words` is answered after `ms`. */
  slowAnswer?: { words: string; ms: number };
  /** With `echo`: a message containing `words` makes the Agent ask this question and answer with the chosen option. */
  asks?: { words: string; question: string; options: readonly string[] };
  /** Exposes gates for native request withdrawal, abort acknowledgement and the next reply. */
  stopOpenRequest?: boolean;
  /** Keeps the conversations in a file across restarts, as `echo` does. */
  keepConversations?: boolean;
}): Promise<void> {
  const script = join(directory, 'fake-opencode-native.mjs');
  await writeFile(script, String.raw`
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

if (process.argv.includes('--version')) {
  console.log('1.2.27');
  process.exit(0);
}
const portAt = process.argv.indexOf('--port');
if (!process.argv.includes('serve') || portAt < 0) process.exit(1);
const port = Number(process.argv[portAt + 1]);
const config = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT ?? '{}');
const echo = ${options?.echo === true};
const keeps = echo || ${options?.keepConversations === true};
const store = new URL('./native-opencode-store.json', import.meta.url);
const sessions = new Map();
// Conversations this process is writing to. As with OpenCode's database, every process sees what another one kept.
const writing = new Map();
const load = () => {
  if (!keeps || !existsSync(store)) return;
  for (const [id, kept] of JSON.parse(readFileSync(store, 'utf8'))) if (!writing.get(id)) sessions.set(id, kept);
};
load();
const save = () => {
  if (!keeps) return;
  load();
  const next = new URL('./native-opencode-store.' + process.pid + '.json', import.meta.url);
  writeFileSync(next, JSON.stringify([...sessions]));
  renameSync(next, store);
};
const publish = (type, properties) => {
  for (const subscriber of subscribers) subscriber.write('data: ' + JSON.stringify({ type, properties }) + '\n\n');
};
const subscribers = new Set();
const rateLimitedModelId = ${JSON.stringify(options?.rateLimitedModelId ?? null)};
const rateLimitedPrompt = ${JSON.stringify(options?.rateLimitedPrompt ?? null)};
const auditNativeSessions = ${options?.auditNativeSessions === true};
const nativeReply = ${JSON.stringify(options?.nativeReply ?? null)};
const declaredModel = nativeReply?.modelId ?? rateLimitedModelId;
const nativeModelSeparator = declaredModel?.indexOf('/') ?? -1;
const nativeProviderId = declaredModel?.slice(0, nativeModelSeparator);
const nativeModelId = declaredModel?.slice(nativeModelSeparator + 1);
const providerCredentialKeys = ${JSON.stringify(OPENCODE_PROVIDER_OWNED_ENV_KEYS.filter(key => key !== OPENCODE_CONFIG_CONTENT_ENV_KEY))};
const expandEnvironment = value => value?.replace(/\{env:([^}]+)\}/g, (_match, key) => process.env[key] ?? '');
const slowAnswer = ${JSON.stringify(options?.slowAnswer ?? null)};
const asks = ${JSON.stringify(options?.asks ?? null)};
const stopOpenRequest = ${options?.stopOpenRequest === true};
const questions = new Map();
const permissions = new Map();
const gates = new Map();
const aborts = new Set();
const audit = (event, details) => appendFileSync(new URL('./native-opencode-stop.log', import.meta.url),
  JSON.stringify({ event, port, ...details }) + '\n');
const hold = key => new Promise(resolve => gates.set(key, resolve));
const withdraw = (sessionID, kind, pending) => {
  for (const [requestID, entry] of pending) {
    if (entry.request.sessionID !== sessionID) continue;
    pending.delete(requestID);
    audit(kind + ' withdrawn', { sessionId: sessionID });
    publish(kind === 'question' ? 'question.rejected' : 'permission.replied',
      { sessionID, requestID, ...(kind === 'permission' ? { reply: 'reject' } : {}) });
    entry.resolve(null);
  }
};
// As OpenCode does: its question tool runs in the conversation until somebody answers.
const ask = async (sessionID, opened) => {
  const input = { questions: [{ question: asks.question, header: 'Choice', options: asks.options.map(label => ({ label, description: 'Use ' + label })) }] };
  const start = Date.now();
  const part = { id: 'prt_' + randomUUID(), sessionID, messageID: opened.info.id, type: 'tool', tool: 'question', callID: 'call_' + randomUUID(),
    state: { status: 'running', input, time: { start } } };
  const tell = () => { save(); publish('message.part.updated', { part }); };
  opened.parts.push(part);
  tell();
  const request = { id: 'que_' + randomUUID(), sessionID, questions: input.questions, tool: { messageID: opened.info.id, callID: part.callID } };
  const answers = await new Promise(resolve => {
    questions.set(request.id, { request, resolve });
    publish('question.asked', request);
  });
  if (answers === null) return null;
  part.state = { status: 'completed', input, output: 'Answered', title: 'Asked 1 question', metadata: { answers }, time: { start, end: Date.now() } };
  tell();
  return { providerId: 'fixture', model: 'echo', text: 'Chosen ' + (answers[0]?.[0] ?? 'nothing') };
};
const vendorReply = async (input, requestedModel) => {
  if (slowAnswer && input.includes(slowAnswer.words)) await new Promise(resolve => setTimeout(resolve, slowAnswer.ms));
  if (echo) return { providerId: 'fixture', model: 'echo', text: 'Answer to ' + input };
  const slash = config.model?.indexOf('/') ?? -1;
  const providerId = requestedModel?.providerID ?? config.model?.slice(0, slash);
  const model = requestedModel?.modelID ?? config.model?.slice(slash + 1);
  const provider = config.provider?.[providerId];
  if (nativeReply && providerId + '/' + model === nativeReply.modelId) {
    const providerEnvironmentPresent = Object.keys(config.provider ?? {}).length > 0
      || providerCredentialKeys.some(key => Object.hasOwn(process.env, key));
    appendFileSync(new URL('./native-opencode-isolation.log', import.meta.url),
      JSON.stringify({ modelId: nativeReply.modelId, providerEnvironmentPresent }) + '\n');
    return { providerId, model, text: nativeReply.text };
  }
  if (!provider?.options?.baseURL || !model) throw new Error('Missing selected native Provider configuration');
  const chat = provider.npm === '@ai-sdk/openai-compatible';
  const headers = { 'content-type': 'application/json' };
  if (provider.options.apiKey) headers.authorization = 'Bearer ' + expandEnvironment(provider.options.apiKey);
  for (const [name, value] of Object.entries(provider.options.headers ?? {})) {
    headers[name] = expandEnvironment(value);
  }
  const request = await fetch(provider.options.baseURL.replace(/\/$/, '') + (chat ? '/chat/completions' : '/responses'), {
    method: 'POST', headers,
    body: JSON.stringify(chat ? { model, messages: [{ role: 'user', content: input }] } : { model, input }),
  });
  if (!request.ok) throw new Error('Synthetic upstream refused with status ' + request.status);
  const reply = await request.json().catch(() => { throw new Error('Synthetic upstream response is not JSON'); });
  const text = chat ? reply.choices?.[0]?.message?.content : reply.output?.[0]?.content?.[0]?.text;
  if (typeof text !== 'string') throw new Error('Synthetic upstream response lacks the selected protocol text');
  return { providerId, model, text };
};
createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path.startsWith('/session')) load();
  const reply = (value, status = 200) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
  const payload = async () => {
    let body = '';
    for await (const chunk of request) body += chunk;
    return JSON.parse(body);
  };
  if (stopOpenRequest && request.method === 'POST' && path.startsWith('/fixture/')) {
    const { sessionId } = await payload();
    const gate = path.slice('/fixture/'.length);
    if (gate === 'withdraw') {
      withdraw(sessionId, 'question', questions);
      withdraw(sessionId, 'permission', permissions);
    } else {
      const key = gate + ':' + sessionId;
      const release = gates.get(key);
      if (!release) return reply(false, 404);
      gates.delete(key);
      release();
    }
    return reply(true);
  }
  if (path === '/global/health') return reply({ healthy: true, version: '1.2.27' });
  if (path === '/event' || path === '/global/event') {
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.write('data: {"type":"server.connected","properties":{}}\n\n');
    subscribers.add(response);
    response.once('close', () => subscribers.delete(response));
    return;
  }
  if (request.method === 'POST' && path === '/session') {
    const now = Date.now();
    const session = { id: 'ses_' + randomUUID(), projectID: 'fixture', directory: process.cwd(),
      title: 'Synthetic OpenCode Session', version: '1.2.27', time: { created: now, updated: now } };
    sessions.set(session.id, { session, messages: [] });
    save();
    if (auditNativeSessions) {
      const separator = config.model?.indexOf('/') ?? -1;
      const provider = separator < 0 ? undefined : config.provider?.[config.model.slice(0, separator)];
      appendFileSync(new URL('./native-opencode-sessions.log', import.meta.url), JSON.stringify({
        modelId: separator < 0 ? null : config.model.slice(separator + 1), baseUrl: provider?.options?.baseURL ?? null,
      }) + '\n');
    }
    return reply(session);
  }
  if (path === '/session/status' || path === '/global/config') return reply({});
  if (path === '/provider') {
    if (!nativeProviderId || !nativeModelId) return reply({ all: [], connected: [], default: {} });
    return reply({
      all: [{ id: nativeProviderId, models: { [nativeModelId]: { id: nativeModelId } } }],
      connected: [nativeProviderId],
      default: { [nativeProviderId]: nativeModelId },
    });
  }
  if (path === '/session') return reply([...sessions.values()].map(item => item.session));
  if (path === '/mcp' && request.method === 'POST') return reply({ [(await payload()).name]: { status: 'connected' } });
  if (path.endsWith('/disconnect')) return reply(true);
  if (path.endsWith('/abort')) {
    if (stopOpenRequest) {
      const sessionId = path.split('/')[2];
      audit('abort', { sessionId });
      if (!aborts.has(sessionId)) {
        aborts.add(sessionId);
        await hold('abort:' + sessionId);
      }
      audit('abort acknowledged', { sessionId });
    }
    return reply(true);
  }
  if (path === '/question') return reply([...questions.values()].map(open => open.request));
  if (stopOpenRequest && path === '/permission') return reply([...permissions.values()].map(open => open.request));
  if (stopOpenRequest && ['/agent', '/command', '/skill'].includes(path)) return reply([]);
  if (stopOpenRequest && /^\/(question|permission)\/[^/]+\/(reply|reject)$/.test(path)) {
    audit('request response', { path });
  }
  const [, questionId, decision] = /^\/question\/([^/]+)\/(reply|reject)$/.exec(path) ?? [];
  if (questionId) {
    const open = questions.get(questionId);
    if (!open) return reply({}, 404);
    const answers = decision === 'reply' ? (await payload()).answers : [];
    questions.delete(questionId);
    publish(decision === 'reply' ? 'question.replied' : 'question.rejected', { sessionID: open.request.sessionID, requestID: questionId, answers });
    open.resolve(answers);
    return reply(true);
  }
  const [, sessionId, operation] = /^\/session\/([^/]+)(?:\/([^/]+))?$/.exec(path) ?? [];
  const active = sessions.get(sessionId);
  if (!active) return reply({}, 404);
  if (!operation) return reply(active.session);
  if (operation === 'todo' || operation === 'children') return reply([]);
  if (operation === 'message' && request.method === 'GET') return reply(active.messages);
  if (operation !== 'message') return reply({}, 404);
  writing.set(sessionId, (writing.get(sessionId) ?? 0) + 1);
  const prompt = await payload();
  const text = prompt.parts.filter(part => part.type === 'text').map(part => part.text).join('\n');
  if (stopOpenRequest) audit('prompt', { sessionId, text });
  // As OpenCode does: the question and the still empty answer are in the conversation from the start.
  const begin = (providerID, modelID) => {
    const now = Date.now();
    const userId = prompt.messageID ?? 'msg_' + randomUUID();
    active.messages.push({ info: { id: userId, sessionID: sessionId, role: 'user',
      time: { created: now }, agent: 'build', model: { providerID, modelID } },
      parts: prompt.parts.map(part => ({ ...part, id: 'prt_' + randomUUID(), messageID: userId, sessionID: sessionId })) });
    const opened = { info: { id: 'msg_' + randomUUID(), sessionID: sessionId, parentID: userId, role: 'assistant',
      time: { created: now }, modelID, providerID, mode: 'build', path: { cwd: process.cwd(), root: process.cwd() }, cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } }, parts: [] };
    active.messages.push(opened);
    return opened;
  };
  try {
    const opened = echo ? begin('fixture', 'echo') : null;
    if (opened) {
      save();
      // It also tells its listeners at once that it works, long before there is an answer.
      publish('message.updated', { info: active.messages.find(message => message.info.id === opened.info.parentID).info });
      publish('session.status', { sessionID: sessionId, status: { type: 'busy' } });
      publish('message.updated', { info: opened.info });
    }
    const selectedModelId = prompt.model && prompt.model.providerID + '/' + prompt.model.modelID;
    const rateLimited = rateLimitedModelId !== null && selectedModelId === rateLimitedModelId
      && (rateLimitedPrompt === null || text.includes(rateLimitedPrompt));
    // Permission and question occurrences have different V1 withdrawal events in OpenCode 1.19.6.
    const askPermission = async () => {
      const input = { command: 'printf native_probe' };
      const id = 'per_' + randomUUID();
      const callID = 'call_' + randomUUID();
      const part = { id: 'prt_' + randomUUID(), sessionID: sessionId, messageID: opened.info.id, type: 'tool', tool: 'bash',
        callID, state: { status: 'running', input, time: { start: Date.now() } } };
      opened.parts.push(part);
      save();
      publish('message.part.updated', { part });
      const request = { id, sessionID: sessionId, permission: 'bash', always: ['printf *'], patterns: [input.command],
        metadata: input, tool: { messageID: opened.info.id, callID } };
      return await new Promise(resolve => {
        permissions.set(id, { request, resolve });
        publish('permission.asked', request);
      });
    };
    if (stopOpenRequest && text.includes('next reply')) await hold('answer:' + sessionId);
    const answer = rateLimited
      ? { providerId: nativeProviderId, model: nativeModelId, text: '' }
      : opened && stopOpenRequest && text.includes('open permission') ? await askPermission()
      : opened && asks && text.includes(asks.words) ? await ask(sessionId, opened)
      : await vendorReply(text, prompt.model);
    if (answer === null) {
      // The aborted HTTP prompt no longer belongs to the new turn.
      return reply(opened);
    }
    const { info } = opened ?? begin(answer.providerId, answer.model);
    const { id: messageId, parentID: userId } = info;
    const now = Date.now();
    const error = { name: 'APIError', data: { statusCode: 429, isRetryable: true } };
    const assistant = { info: { id: messageId, sessionID: sessionId, parentID: userId, role: 'assistant',
      time: { created: info.time.created, completed: now }, modelID: answer.model, providerID: answer.providerId,
      mode: 'build', path: { cwd: process.cwd(), root: process.cwd() }, cost: 0,
      tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } },
      ...(rateLimited ? { error } : { finish: 'stop' }) },
      parts: rateLimited ? [] : [...(opened?.parts ?? []), { id: 'prt_' + randomUUID(), sessionID: sessionId, messageID: messageId, type: 'text', text: answer.text }] };
    active.messages[active.messages.findIndex(message => message.info.id === messageId)] = assistant;
    save();
    if (stopOpenRequest && !rateLimited) audit('answer', { sessionId, text: answer.text });
    if (echo) {
      appendFileSync(new URL('./native-opencode-prompts.log', import.meta.url), JSON.stringify({ sessionId, text }) + '\n');
      save();
      publish('message.part.updated', { part: assistant.parts.at(-1) });
      publish('message.updated', { info: assistant.info });
      publish('session.idle', { sessionID: sessionId });
    }
    if (rateLimited) {
      publish('session.error', { sessionID: sessionId, error });
      publish('session.idle', { sessionID: sessionId });
      appendFileSync(new URL('./native-opencode-rate-limit.log', import.meta.url),
        JSON.stringify({ sessionId, userId, selectedModelId, input: text }) + '\n');
    }
    return reply(assistant);
  } catch (error) {
    const reason = error.message === 'Missing selected native Provider configuration' ? 'missing_provider'
      : /^Synthetic upstream (?:refused with status \d{3}|response is not JSON|response lacks the selected protocol text)$/.test(error.message) ? error.message
      : error.message === 'fetch failed' ? 'fetch_failed' : 'provider_response_unavailable';
    appendFileSync(new URL('./native-opencode-failures.log', import.meta.url), reason + '\n');
    return reply({ error: error.message }, 502);
  } finally {
    writing.set(sessionId, writing.get(sessionId) - 1);
  }
}).listen(port, '127.0.0.1');
`);
  const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
  writeExecutableShimSync({ dir: directory, fileName: process.platform === 'win32' ? 'opencode.cmd' : 'opencode',
    contents: process.platform === 'win32' ? `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`
      : `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(script)} "$@"\n` });
}
